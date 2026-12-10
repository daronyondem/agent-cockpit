#include <sys/wait.h>
#define main inspector_main
#include "../../scripts/antigravity-process-inspector.c"
#undef main

static int worker(void) {
    signal(SIGTERM, SIG_IGN);
    alarm(12);
    puts("ready"); fflush(stdout);
    while (1) pause();
}

static int checked_signal(pid_t child, const struct proc_bsdinfo *identity, const char *signal_name) {
    char pid_text[32], start_text[32], uid_text[32], real_uid_text[32];
    snprintf(pid_text, sizeof(pid_text), "%d", child);
    snprintf(start_text, sizeof(start_text), "%" PRIu64, started(identity));
    snprintf(uid_text, sizeof(uid_text), "%u", identity->pbi_uid);
    snprintf(real_uid_text, sizeof(real_uid_text), "%u", identity->pbi_ruid);
    char *args[] = { "inspector", "signal", pid_text, start_text, uid_text, real_uid_text, (char *)signal_name };
    return inspector_main(7, args);
}

int main(int argc, char **argv) {
    if (argc == 2 && !strcmp(argv[1], "worker")) return worker();
    if (argc > 2 || (argc == 2 && strcmp(argv[1], "SIGKILL") && strcmp(argv[1], "SIGSTOP"))) return 2;
    int signal_number = argc == 2 && !strcmp(argv[1], "SIGSTOP") ? SIGSTOP : SIGKILL;
    alarm(20);
    int output[2], input[2];
    if (pipe(output) || pipe(input)) return 1;
    pid_t child = fork();
    if (child < 0) return 1;
    if (child == 0) {
        close(output[0]); close(input[1]);
        if (dup2(output[1], STDOUT_FILENO) < 0) _exit(1);
        close(output[1]);
        signal(SIGTERM, SIG_IGN); alarm(12);
        puts("ready"); fflush(stdout);
        char command;
        if (read(input[0], &command, 1) != 1 || command != 'G') _exit(1);
        close(input[0]);
        execl(argv[0], argv[0], "worker", (char *)NULL);
        _exit(1);
    }
    close(output[1]); close(input[0]);
    FILE *reader = fdopen(output[0], "r");
    char line[32]; int passed = 0, status;
    audit_token_t before = {{0}}, after = {{0}}, wrong;
    struct proc_bsdinfo first, second;
    if (!reader || !fgets(line, sizeof(line), reader) || strcmp(line, "ready\n")
        || audit_identity(child, &before) != 1 || inspect(child, &first) != 1) goto cleanup;
    wrong = before;
    /* Deliberate invalid token fixture, not production token construction. */
    wrong.val[7]++;
    if (proc_signal_with_audittoken(&wrong, signal_number) != ESRCH
        || proc_signal_with_audittoken(&before, SIGTERM) != 0) goto cleanup;
    if (write(input[1], "G", 1) != 1 || !fgets(line, sizeof(line), reader) || strcmp(line, "ready\n")
        || audit_identity(child, &after) != 1 || inspect(child, &second) != 1
        || started(&first) != started(&second)
        || audit_token_to_pidversion(before) == audit_token_to_pidversion(after)
        || proc_signal_with_audittoken(&before, signal_number) != ESRCH) goto cleanup;
    if (signal_number == SIGSTOP) {
        struct proc_bsdinfo changed = second, stopped_info;
        changed.pbi_start_tvusec++;
        if (checked_signal(child, &changed, "SIGSTOP") != 4 || waitpid(child, &status, WNOHANG | WUNTRACED) != 0) goto cleanup;
        changed = second; changed.pbi_uid++;
        if (checked_signal(child, &changed, "SIGSTOP") != 2 || waitpid(child, &status, WNOHANG | WUNTRACED) != 0) goto cleanup;
        changed = second; changed.pbi_ruid++;
        if (checked_signal(child, &changed, "SIGSTOP") != 2 || waitpid(child, &status, WNOHANG | WUNTRACED) != 0) goto cleanup;
        if (checked_signal(child, &second, "SIGSTOP") != 0 || waitpid(child, &status, WUNTRACED) != child
            || !WIFSTOPPED(status) || WSTOPSIG(status) != SIGSTOP || inspect(child, &stopped_info) != 1
            || stopped_info.pbi_status != SSTOP || started(&second) != started(&stopped_info)
            || checked_signal(child, &second, "SIGKILL") != 0) goto cleanup;
    } else if (proc_signal_with_audittoken(&after, SIGKILL) != 0) goto cleanup;
    if (waitpid(child, &status, 0) != child) goto cleanup;
    child = 0;
    if (!WIFSIGNALED(status) || WTERMSIG(status) != SIGKILL
        || proc_signal_with_audittoken(&after, signal_number) != ESRCH) goto cleanup;
    passed = 1;
cleanup:
    close(input[1]);
    if (child > 0) {
        /* No unchecked PID fallback. Child lifetime remains bounded if token access fails. */
        audit_token_t current = {{0}};
        if (audit_identity(child, &current) == 1) (void)proc_signal_with_audittoken(&current, SIGKILL);
        (void)waitpid(child, &status, 0);
    }
    if (reader) fclose(reader); else close(output[0]);
    if (!passed) return 1;
    if (signal_number == SIGSTOP) puts("audit-fixture:stop:kill:wrong-version:stale-exec:unchanged-start:checked-start:checked-uids:exit");
    else puts("audit-fixture:term:kill:wrong-version:stale-exec:unchanged-start:exit");
    return 0;
}
