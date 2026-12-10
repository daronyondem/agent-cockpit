#include <signal.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/types.h>
#include <unistd.h>

/* Bounded fixture only. stdin gates fork until the supervisor captured the root. */
int main(int argc, char **argv) {
    if (argc == 2 && !strcmp(argv[1], "worker")) {
        signal(SIGTERM, SIG_IGN);
        alarm(12);
        printf("worker:%d\n", getpid()); fflush(stdout);
        while (1) pause();
    }
    if (argc != 2 || (strcmp(argv[1], "marked") && strcmp(argv[1], "markerless"))) return 2;
    alarm(15);
    puts("ready"); fflush(stdout);
    if (getchar() != 'G') return 2;
    pid_t child = fork();
    if (child < 0) return 3;
    if (child == 0) {
        if (setsid() < 0) _exit(4);
        if (!strcmp(argv[1], "markerless")) unsetenv("AGENT_COCKPIT_ANTIGRAVITY_SCOPE");
        signal(SIGTERM, SIG_IGN);
        alarm(12);
        while (getppid() != 1) usleep(1000);
        execl(argv[0], argv[0], "worker", (char *)NULL);
        _exit(5);
    }
    printf("orphan:%d\n", child); fflush(stdout);
    return 0;
}
