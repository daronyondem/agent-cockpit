#include <errno.h>
#include <libproc.h>
#include <mach/mach.h>
#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/sysctl.h>
#include <unistd.h>

static const char *scenario;
static int signals_sent;
static int metadata_reads;
static int fallback_reads;
static int result_reported;
static int token_reads;
static int released_ports;
static int audit_calls;
static int raw_signals;
static int expected_signal = SIGKILL;
static int delivered_signal;

static void report_early_exit(void) {
    if (!result_reported) fprintf(stderr, "fixture-result:3:%d:%d:%d\n", signals_sent, metadata_reads, fallback_reads);
}

static uid_t fixture_uid(void) { return 501; }
static pid_t fixture_pid(void) { return 900; }
static int fixture_list(uint32_t type, uint32_t info, void *buffer, int size) {
    (void)type; (void)info;
    if (!strcmp(scenario, "saturated")) return size;
    if (!strcmp(scenario, "misaligned")) return 3;
    if (!strcmp(scenario, "list-error")) { errno = EPERM; return 0; }
    ((pid_t *)buffer)[0] = 100;
    return sizeof(pid_t);
}
static int fixture_info(int pid, int flavor, uint64_t arg, void *buffer, int size) {
    (void)flavor; (void)arg; (void)size; metadata_reads++;
    if (!strcmp(scenario, "signal-gone") && audit_calls) { errno = ESRCH; return 0; }
    if (!strcmp(scenario, "eacces")) { errno = EACCES; return 0; }
    if (!strcmp(scenario, "second-read-error") && metadata_reads > 1) { errno = EACCES; return 0; }
    if (!strcmp(scenario, "gone")) { errno = ESRCH; return 0; }
    if (!strcmp(scenario, "zero-gone") || !strcmp(scenario, "live-denied") || !strcmp(scenario, "zombie-denied") || strstr(scenario, "sysctl")
      || (!strcmp(scenario, "mixed") && metadata_reads > 1) || (!strcmp(scenario, "mixed-mismatch") && metadata_reads > 1)) { errno = EPERM; return 0; }
    if (!strcmp(scenario, "short")) return 1;
    struct proc_bsdinfo *row = buffer;
    memset(row, 0, sizeof(*row)); row->pbi_pid = pid; row->pbi_ppid = 1; row->pbi_pgid = pid;
    row->pbi_uid = !strcmp(scenario, "effective-uid-changed") || (!strcmp(scenario, "second-uid-changed") && metadata_reads > 1) ? 502 : 501;
    row->pbi_ruid = !strcmp(scenario, "uid-changed") || (!strcmp(scenario, "second-real-uid-changed") && metadata_reads > 1) ? 502 : 501;
    row->pbi_start_tvsec = 10; row->pbi_start_tvusec = !strcmp(scenario, "start-changed") && metadata_reads > 1 ? 2 : 1;
    row->pbi_status = !strcmp(scenario, "stopped") ? SSTOP : 2;
    return sizeof(*row);
}
static int fixture_kill(pid_t pid, int signal_number) {
    (void)pid;
    if (signal_number == 0) {
        if (!strcmp(scenario, "zero-gone")) { errno = ESRCH; return -1; }
        if (!strcmp(scenario, "sysctl-errno-clobber")) errno = EACCES;
        return 0;
    }
    signals_sent++;
    raw_signals++;
    if (!strcmp(scenario, "signal-denied")) { errno = EPERM; return -1; }
    return 0;
}
static kern_return_t fixture_task_name(mach_port_name_t task, int pid, mach_port_name_t *name) {
    (void)task; (void)pid;
    if (!strcmp(scenario, "token-denied")) return KERN_FAILURE;
    if (!strcmp(scenario, "token-dead-port")) { *name = MACH_PORT_DEAD; return KERN_SUCCESS; }
    if (!strcmp(scenario, "token-second-denied") && token_reads) return KERN_FAILURE;
    *name = 123; return KERN_SUCCESS;
}
static kern_return_t fixture_task_info(task_name_t name, task_flavor_t flavor, task_info_t value, mach_msg_type_number_t *count) {
    (void)name; (void)flavor; token_reads++;
    audit_token_t *token = (audit_token_t *)value; memset(token, 0, sizeof(*token));
    token->val[1] = 501; token->val[3] = 501; token->val[5] = 100; token->val[7] = 7;
    if (!strcmp(scenario, "token-info-denied")) return KERN_FAILURE;
    if (!strcmp(scenario, "token-short")) (*count)--;
    if (!strcmp(scenario, "token-pid")) token->val[5]++;
    if (!strcmp(scenario, "token-uid")) token->val[1]++;
    if (!strcmp(scenario, "token-ruid")) token->val[3]++;
    if (!strcmp(scenario, "token-changed") && token_reads > 1) token->val[7]++;
    if (!strcmp(scenario, "token-credentials-changed") && token_reads > 1) token->val[3]++;
    if (!strcmp(scenario, "token-session-changed") && token_reads > 1) token->val[6]++;
    return KERN_SUCCESS;
}
static kern_return_t fixture_deallocate(mach_port_name_t task, mach_port_name_t name) {
    (void)task; (void)name; released_ports++;
    return !strcmp(scenario, "token-release-denied") ? KERN_FAILURE : KERN_SUCCESS;
}
static int fixture_audit_signal(audit_token_t *token, int signal_number) {
    if (token->val[5] != 100 || token->val[7] != 7 || signal_number != expected_signal) return EINVAL;
    delivered_signal = signal_number;
    signals_sent++; audit_calls++;
    if (!strcmp(scenario, "signal-denied")) return EPERM;
    if (!strcmp(scenario, "signal-stale")) return ESRCH;
    if (!strcmp(scenario, "signal-gone")) return ESRCH;
    if (!strcmp(scenario, "signal-invalid")) return EINVAL;
    return 0;
}
static int fixture_sysctl(int *mib, unsigned int count, void *buffer, size_t *size, void *value, size_t length) {
    (void)count; (void)value; (void)length;
    fallback_reads++;
    struct kinfo_proc *row = buffer;
    if (!strcmp(scenario, "live-denied") || !strcmp(scenario, "zombie-denied")) { errno = EPERM; return -1; }
    if (!strcmp(scenario, "sysctl-error")) { errno = EACCES; return -1; }
    if (!strcmp(scenario, "sysctl-second-error") && fallback_reads > 1) { errno = EACCES; return -1; }
    memset(row, 0, sizeof(*row)); row->kp_proc.p_pid = mib[3]; row->kp_proc.p_stat = !strcmp(scenario, "zombie-denied") ? SZOMB : 2;
    row->kp_eproc.e_ppid = 1; row->kp_eproc.e_pgid = mib[3]; row->kp_eproc.e_ucred.cr_uid = 501;
    row->kp_eproc.e_pcred.p_ruid = !strcmp(scenario, "sysctl-uid") ? 502 : 501;
    row->kp_proc.p_starttime.tv_sec = 10; row->kp_proc.p_starttime.tv_usec = !strcmp(scenario, "sysctl-start") || !strcmp(scenario, "mixed-mismatch") ? 2 : 1;
    if (!strcmp(scenario, "sysctl-negative-time")) row->kp_proc.p_starttime.tv_sec = -1;
    if (!strcmp(scenario, "sysctl-zero-time")) row->kp_proc.p_starttime.tv_sec = 0;
    if (!strcmp(scenario, "sysctl-overflow-time")) row->kp_proc.p_starttime.tv_sec = INT64_MAX;
    if (!strcmp(scenario, "sysctl-negative-usec")) row->kp_proc.p_starttime.tv_usec = -1;
    if (!strcmp(scenario, "sysctl-large-usec")) row->kp_proc.p_starttime.tv_usec = 1000000;
    if (!strcmp(scenario, "sysctl-status")) row->kp_proc.p_stat = 99;
    if (!strcmp(scenario, "sysctl-stopped")) row->kp_proc.p_stat = SSTOP;
    if (!strcmp(scenario, "sysctl-zombie")) row->kp_proc.p_stat = SZOMB;
    if (!strcmp(scenario, "sysctl-pid")) row->kp_proc.p_pid++;
    if (!strcmp(scenario, "sysctl-parent")) row->kp_eproc.e_ppid = -1;
    if (!strcmp(scenario, "sysctl-group")) row->kp_eproc.e_pgid = 0;
    if (!strcmp(scenario, "sysctl-zero")) { *size = 0; return 0; }
    if (!strcmp(scenario, "sysctl-short")) { *size = 1; return 0; }
    if (!strcmp(scenario, "sysctl-oversized")) { *size = sizeof(*row) + 1; return 0; }
    *size = sizeof(*row); return 0;
}

#define proc_listpids fixture_list
#define proc_pidinfo fixture_info
#define kill fixture_kill
#define sysctl fixture_sysctl
#define getuid fixture_uid
#define getpid fixture_pid
#define task_name_for_pid fixture_task_name
#define task_info fixture_task_info
#define mach_port_deallocate fixture_deallocate
#define proc_signal_with_audittoken fixture_audit_signal
#define main inspector_main
#include "../../scripts/antigravity-process-inspector.c"
#undef main

int main(int argc, char **argv) {
    if (argc != 3 && argc != 4) return 10;
    scenario = argv[1];
    const char *signal_name = argc == 4 ? argv[3] : "SIGKILL";
    if (!strcmp(signal_name, "SIGSTOP")) expected_signal = SIGSTOP;
    else if (strcmp(signal_name, "SIGKILL")) return 10;
    atexit(report_early_exit);
    char *snapshot_args[] = { "inspector", "snapshot", "100" };
    char *signal_args[] = { "inspector", "signal", "100", "10000001", "501", "501", (char *)signal_name };
    int result = !strcmp(argv[2], "snapshot") ? inspector_main(3, snapshot_args) : inspector_main(7, signal_args);
    fprintf(stderr, "fixture-result:%d:%d:%d:%d\n", result, signals_sent, metadata_reads, fallback_reads);
    fprintf(stderr, "token-result:%d:%d\n", token_reads, released_ports);
    fprintf(stderr, "signal-result:%d:%d\n", audit_calls, raw_signals);
    fprintf(stderr, "delivered-signal:%d\n", delivered_signal);
    result_reported = 1;
    return 0;
}
