#include <errno.h>
#include <signal.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <unistd.h>

extern char **environ;

/* Research fixtures self-exit; no process-table adoption or numeric cleanup. */
int main(int argc, char **argv) {
    if (argc == 3 && !strcmp(argv[1], "limit")) {
        if (getuid() == 0 || geteuid() == 0) return 7;
        struct rlimit limit = { 0, 0 };
        if (setrlimit(RLIMIT_NPROC, &limit)) return 8;
        if (getrlimit(RLIMIT_NPROC, &limit) || limit.rlim_cur || limit.rlim_max) return 9;
        limit.rlim_cur = limit.rlim_max = 1;
        if (!setrlimit(RLIMIT_NPROC, &limit) || errno != EPERM) return 10;
        printf("{\"hardLimitZero\":true,\"raiseDenied\":true}\n"); fflush(stdout);
        execl(argv[0], argv[0], argv[2], (char *)NULL);
        return 11;
    }
    if (argc != 2) return 2;
    alarm(6);
    if (!strcmp(argv[1], "worker")) {
        printf("{\"worker\":true,\"pid\":%d}\n", getpid());
        fflush(stdout);
        return 0;
    }
    if (!strcmp(argv[1], "exec-fork")) {
        execl(argv[0], argv[0], "fork", (char *)NULL);
        return 3;
    }
    pid_t child = -1;
    int error = 0;
    if (!strcmp(argv[1], "fork")) {
        child = fork();
        if (child < 0) error = errno;
        if (child == 0) {
            if (setsid() < 0 || unsetenv("AGENT_COCKPIT_ANTIGRAVITY_SCOPE")) _exit(4);
            alarm(3);
            while (getppid() != 1) usleep(1000);
            execl(argv[0], argv[0], "worker", (char *)NULL);
            _exit(5);
        }
    } else if (!strcmp(argv[1], "vfork")) {
        /* Deliberately exercise the deprecated syscall as a denial control. */
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Wdeprecated-declarations"
        child = vfork();
#pragma clang diagnostic pop
        if (child < 0) error = errno;
        if (child == 0) {
            execl(argv[0], argv[0], "worker", (char *)NULL);
            _exit(5);
        }
    } else if (!strcmp(argv[1], "spawn") || !strcmp(argv[1], "shell")) {
        char *worker[] = { argv[0], "worker", NULL };
        char *shell[] = { "/bin/sh", "-c", "printf '{\"worker\":true}\n'", NULL };
        error = posix_spawn(&child, !strcmp(argv[1], "shell") ? "/bin/sh" : argv[0],
            NULL, NULL, !strcmp(argv[1], "shell") ? shell : worker, environ);
        if (error) child = -1;
    } else return 2;
    printf("{\"created\":%s,\"denied\":%s,\"errno\":%d}\n",
        child > 0 ? "true" : "false", error == EPERM ? "true" : "false", error);
    fflush(stdout);
    return child > 0 || error == EPERM || error == EAGAIN ? 0 : 6;
}
