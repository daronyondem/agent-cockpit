#include <errno.h>
#include <bsm/libbsm.h>
#include <inttypes.h>
#include <libproc.h>
#include <limits.h>
#include <mach/mach.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/proc.h>
#include <sys/sysctl.h>
#include <unistd.h>

#define MAX_PIDS 65536

static uint64_t number(const char *text) {
    char *end = NULL;
    if (!text || !*text || *text == '-') exit(2);
    errno = 0;
    uint64_t value = strtoull(text, &end, 10);
    if (errno || !end || *end) exit(2);
    return value;
}

static uint64_t started(const struct proc_bsdinfo *info) {
    if (info->pbi_start_tvusec >= 1000000 || info->pbi_start_tvsec > (UINT64_MAX - info->pbi_start_tvusec) / 1000000) exit(3);
    return info->pbi_start_tvsec * 1000000 + info->pbi_start_tvusec;
}

static int inspect_sysctl(pid_t pid, struct proc_bsdinfo *info) {
    int mib[] = { CTL_KERN, KERN_PROC, KERN_PROC_PID, pid };
    struct kinfo_proc row;
    memset(&row, 0, sizeof(row));
    size_t size = sizeof(row);
    if (sysctl(mib, 4, &row, &size, NULL, 0) != 0 || size != sizeof(row)
        || row.kp_proc.p_pid != pid || row.kp_eproc.e_ppid < 0 || row.kp_eproc.e_pgid < 1
        || row.kp_proc.p_starttime.tv_sec <= 0 || row.kp_proc.p_starttime.tv_usec < 0 || row.kp_proc.p_starttime.tv_usec >= 1000000
        || row.kp_proc.p_stat < SIDL || row.kp_proc.p_stat > SZOMB) return -1;
    memset(info, 0, sizeof(*info));
    info->pbi_pid = (uint32_t)row.kp_proc.p_pid;
    info->pbi_ppid = (uint32_t)row.kp_eproc.e_ppid;
    info->pbi_pgid = (uint32_t)row.kp_eproc.e_pgid;
    info->pbi_uid = row.kp_eproc.e_ucred.cr_uid;
    info->pbi_ruid = row.kp_eproc.e_pcred.p_ruid;
    info->pbi_start_tvsec = (uint64_t)row.kp_proc.p_starttime.tv_sec;
    info->pbi_start_tvusec = (uint64_t)row.kp_proc.p_starttime.tv_usec;
    info->pbi_status = row.kp_proc.p_stat;
    return 1;
}

static int inspect(pid_t pid, struct proc_bsdinfo *info) {
    errno = 0;
    int size = proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, info, sizeof(*info));
    int native_errno = errno;
    if (!size && native_errno == ESRCH) return 0;
    if (!size && kill(pid, 0) < 0 && errno == ESRCH) return 0;
    /* Independent kernel metadata, not an empty-success or permission-bypass signal. */
    if (!size && native_errno == EPERM && inspect_sysctl(pid, info) == 1) return 1;
    if (size != sizeof(*info)) { fprintf(stderr, "metadata-read-failed:%d:%d\n", size, native_errno); return -1; }
    if (info->pbi_pid != (uint32_t)pid || info->pbi_status < SIDL || info->pbi_status > SZOMB) { fprintf(stderr, "metadata-read-failed:%d:0\n", size); return -1; }
    return 1;
}

static int tracked(pid_t pid, int argc, char **argv) {
    for (int index = 2; index < argc; index++) if (number(argv[index]) == (uint64_t)pid) return 1;
    return 0;
}

static int audit_identity(pid_t pid, audit_token_t *token) {
    mach_port_t name = MACH_PORT_NULL;
    kern_return_t result = task_name_for_pid(mach_task_self(), pid, &name);
    if (result != KERN_SUCCESS || !MACH_PORT_VALID(name)) return -1;
    mach_msg_type_number_t count = TASK_AUDIT_TOKEN_COUNT;
    result = task_info(name, TASK_AUDIT_TOKEN, (task_info_t)token, &count);
    kern_return_t released = mach_port_deallocate(mach_task_self(), name);
    if (result != KERN_SUCCESS || released != KERN_SUCCESS || count != TASK_AUDIT_TOKEN_COUNT
        || audit_token_to_pid(*token) != pid || audit_token_to_euid(*token) != getuid()
        || audit_token_to_ruid(*token) != getuid()) return -1;
    return 1;
}

static void diagnose_denial(pid_t pid, int is_tracked) {
    int mib[] = { CTL_KERN, KERN_PROC, KERN_PROC_PID, pid };
    struct kinfo_proc metadata;
    size_t size = sizeof(metadata);
    const char *kind = "unavailable";
    if (sysctl(mib, 4, &metadata, &size, NULL, 0) == 0 && size == sizeof(metadata) && metadata.kp_proc.p_pid == pid)
        kind = metadata.kp_proc.p_stat == SZOMB ? "zombie" : "live";
    fprintf(stderr, "metadata-denial:%s:%s\n", is_tracked ? "tracked" : "untracked", kind);
}

int main(int argc, char **argv) {
    if (argc < 2) return 2;
    if (!strcmp(argv[1], "snapshot")) {
        if (argc > MAX_PIDS + 2) return 2;
        int capacity = MAX_PIDS * (int)sizeof(pid_t);
        pid_t *pids = calloc(2 * MAX_PIDS, sizeof(pid_t));
        if (!pids) return 3;
        int bytes = proc_listpids(PROC_UID_ONLY, getuid(), pids, capacity);
        int real_bytes = proc_listpids(PROC_RUID_ONLY, getuid(), pids + MAX_PIDS, capacity);
        if (bytes <= 0 || bytes >= capacity || bytes % sizeof(pid_t) || real_bytes <= 0 || real_bytes >= capacity || real_bytes % sizeof(pid_t)) { free(pids); return 3; }
        int count = bytes / (int)sizeof(pid_t);
        for (int index = 0; index < real_bytes / (int)sizeof(pid_t); index++) {
            pid_t candidate = pids[MAX_PIDS + index]; int exists = 0;
            for (int entry = 0; entry < count; entry++) if (pids[entry] == candidate) exists = 1;
            if (!exists) { if (count >= MAX_PIDS) { free(pids); return 3; } pids[count++] = candidate; }
        }
        for (int index = 2; index < argc; index++) {
            uint64_t raw = number(argv[index]);
            if (raw <= 1 || raw > INT_MAX) { free(pids); return 2; }
            int exists = 0;
            for (int entry = 0; entry < count; entry++) if (pids[entry] == (pid_t)raw) exists = 1;
            if (!exists) { if (count >= MAX_PIDS) { free(pids); return 3; } pids[count++] = (pid_t)raw; }
        }
        for (int index = 0; index < count; index++) {
            if (pids[index] <= 1) continue;
            struct proc_bsdinfo info;
            int result = inspect(pids[index], &info);
            if (result < 0) { diagnose_denial(pids[index], tracked(pids[index], argc, argv)); free(pids); return 3; }
            if (result == 0) continue;
            if (info.pbi_uid != getuid() && info.pbi_ruid != getuid() && !tracked(pids[index], argc, argv)) continue;
            printf("{\"pid\":%u,\"parent\":%u,\"group\":%u,\"uid\":%u,\"realUid\":%u,\"startMicros\":\"%" PRIu64 "\",\"zombie\":%s,\"stopped\":%s}\n",
                info.pbi_pid, info.pbi_ppid, info.pbi_pgid, info.pbi_uid, info.pbi_ruid, started(&info), info.pbi_status == SZOMB ? "true" : "false", info.pbi_status == SSTOP ? "true" : "false");
        }
        free(pids); return ferror(stdout) ? 3 : 0;
    }
    if (!strcmp(argv[1], "signal") && argc == 7) {
        uint64_t raw = number(argv[2]), expected = number(argv[3]);
        uint64_t effective = number(argv[4]), real = number(argv[5]);
        if (raw <= 1 || raw > INT_MAX || raw == (uint64_t)getpid() || effective != getuid() || real != getuid()) return 2;
        int signal_number = !strcmp(argv[6], "SIGTERM") ? SIGTERM : !strcmp(argv[6], "SIGKILL") ? SIGKILL : !strcmp(argv[6], "SIGSTOP") ? SIGSTOP : 0;
        if (!signal_number) return 2;
        /* Public task-name token acquisition, no task/debug control or private proc-info ABI. */
        audit_token_t before = {{0}}, after = {{0}};
        if (audit_identity((pid_t)raw, &before) < 0) {
            struct proc_bsdinfo absent;
            if (inspect((pid_t)raw, &absent) == 0) { puts("gone"); return 0; }
            return 4;
        }
        struct proc_bsdinfo info;
        for (int check = 0; check < 2; check++) {
            int result = inspect((pid_t)raw, &info);
            if (result == 0) { puts("gone"); return 0; }
            if (result < 0 || started(&info) != expected || info.pbi_uid != effective || info.pbi_ruid != real) return 4;
        }
        if (audit_identity((pid_t)raw, &after) < 0 || memcmp(&before, &after, sizeof(before))) return 4;
        /* This API returns errno directly. ESRCH can be stale exec identity, not absence. */
        int result = proc_signal_with_audittoken(&after, signal_number);
        if (result != 0) {
            if (result == ESRCH && inspect((pid_t)raw, &info) == 0) { puts("gone"); return 0; }
            return 5;
        }
        puts("checked"); return 0;
    }
    return 2;
}
