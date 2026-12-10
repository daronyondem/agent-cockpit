import net from 'net';
import path from 'path';
import express from 'express';
import session from 'express-session';
import FileStoreFactory from 'session-file-store';
import config from './src/config';
import { setupAuth, requireAuth, meHandler } from './src/middleware/auth';
import { ensureCsrfToken } from './src/middleware/csrf';
import { applySecurity } from './src/middleware/security';
import { createChatRouter } from './src/routes/chat';
import { attachWebSocket } from './src/ws';
import { ChatService } from './src/services/chatService';
import { BackendRegistry } from './src/services/backends/registry';
import { ClaudeCodeAdapter } from './src/services/backends/claudeCode';
import { ClaudeCodeInteractiveAdapter } from './src/services/backends/claudeCodeInteractive';
import { KiroAdapter } from './src/services/backends/kiro';
import { GrokBuildAdapter } from './src/services/backends/grok';
import { CodexAdapter } from './src/services/backends/codex';
import { OpenCodeAdapter } from './src/services/backends/opencode';
import { CortexCodeAdapter } from './src/services/backends/cortex';
import { CopilotAdapter } from './src/services/backends/copilot';
import { AntigravityAdapter } from './src/services/backends/antigravity';
import { UpdateService } from './src/services/updateService';
import { CliUpdateService } from './src/services/cliUpdateService';
import { ClaudePlanUsageService } from './src/services/claudePlanUsageService';
import { KiroPlanUsageService } from './src/services/kiroPlanUsageService';
import { CodexPlanUsageService } from './src/services/codexPlanUsageService';
import { InstallStateService } from './src/services/installStateService';
import { InstallDoctorService } from './src/services/installDoctorService';
import { DataMigrationService } from './src/services/dataMigrationService';
import { detectLibreOffice } from './src/services/knowledgeBase/libreOffice';
import { detectPandoc } from './src/services/knowledgeBase/pandoc';
import { WebBuildService } from './src/services/webBuildService';
import { MobileBuildService } from './src/services/mobileBuildService';
import { logger } from './src/utils/logger';
import type { Request, Response, NextFunction } from './src/types';

const FileStore = FileStoreFactory(session);
const log = logger.child({ module: 'server' });

const pendingImport = DataMigrationService.applyPendingImport(config.AGENT_COCKPIT_DATA_DIR);
if (pendingImport.applied) {
  log.info('Applied pending data import', { backupPath: pendingImport.backupPath });
} else if (pendingImport.error) {
  log.error('Pending data import failed', { error: pendingImport.error });
}

const app = express();
let shuttingDown = false;
app.use((_req: Request, res: Response, next: NextFunction) => {
  if (shuttingDown) {
    res.status(503).json({ error: 'Server is shutting down.' });
    return;
  }
  next();
});

app.set('trust proxy', 1);

applySecurity(app);

const sessionStore = new FileStore({
  path: path.join(config.AGENT_COCKPIT_DATA_DIR, 'sessions'),
  ttl: 24 * 60 * 60,
  retries: process.platform === 'win32' ? 3 : 0,
});

app.use(session({
  store: sessionStore,
  secret: config.SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  // Rolling: every authenticated request resets cookie.maxAge so an active
  // user never hits the 24h wall mid-workflow. Idle users still expire after
  // 24h of no activity.
  rolling: true,
  cookie: {
    secure: 'auto',
    httpOnly: true,
    sameSite: 'lax',
    maxAge: 24 * 60 * 60 * 1000,
  },
}));

// Passport 0.7 regenerate/save polyfill — must come BEFORE setupAuth
app.use((req: Request, _res: Response, next: NextFunction) => {
  if (req.session && !req.session.regenerate) {
    (req.session as any).regenerate = (cb: () => void) => cb();
  }
  if (req.session && !req.session.save) {
    (req.session as any).save = (cb: () => void) => cb();
  }
  next();
});

// Public brand asset — served without auth so /auth/login can render the
// Agent Cockpit logo. One targeted route instead of a blanket public-asset
// mount, so the rest of public/ stays behind requireAuth.
app.get('/logo-full-no-text.svg', (_req: Request, res: Response): void => {
  res.sendFile(path.join(__dirname, 'public', 'logo-full-no-text.svg'));
});

setupAuth(app, config);

app.use(requireAuth);
app.use(ensureCsrfToken);

app.use(express.json());

app.get('/api/csrf-token', (req: Request, res: Response) => {
  res.json({ csrfToken: req.session.csrfToken });
});

app.get('/api/me', meHandler);

const backendRegistry = new BackendRegistry();
backendRegistry.register(new ClaudeCodeAdapter({ workingDir: config.DEFAULT_WORKSPACE }));
backendRegistry.register(new ClaudeCodeInteractiveAdapter({ workingDir: config.DEFAULT_WORKSPACE }));
backendRegistry.register(new KiroAdapter({ workingDir: config.DEFAULT_WORKSPACE }));
backendRegistry.register(new GrokBuildAdapter({ workingDir: config.DEFAULT_WORKSPACE }));
backendRegistry.register(new CodexAdapter({
  workingDir: config.DEFAULT_WORKSPACE,
  approvalPolicy: config.CODEX_APPROVAL_POLICY,
  sandbox: config.CODEX_SANDBOX_MODE,
}));
backendRegistry.register(new OpenCodeAdapter({ workingDir: config.DEFAULT_WORKSPACE }));
backendRegistry.register(new CortexCodeAdapter({ workingDir: config.DEFAULT_WORKSPACE }));
backendRegistry.register(new CopilotAdapter({ workingDir: config.DEFAULT_WORKSPACE }));
backendRegistry.register(new AntigravityAdapter({ workingDir: config.DEFAULT_WORKSPACE }));

const chatService = new ChatService(__dirname, {
  defaultWorkspace: config.DEFAULT_WORKSPACE,
  backendRegistry,
  dataRoot: config.AGENT_COCKPIT_DATA_DIR,
});
const cliUpdateService = new CliUpdateService(__dirname);
const claudePlanUsageService = new ClaudePlanUsageService(__dirname, { dataRoot: config.AGENT_COCKPIT_DATA_DIR });
const kiroPlanUsageService = new KiroPlanUsageService(__dirname, { dataRoot: config.AGENT_COCKPIT_DATA_DIR });
const codexPlanUsageService = new CodexPlanUsageService(__dirname, { dataRoot: config.AGENT_COCKPIT_DATA_DIR });
const webBuildService = new WebBuildService(__dirname, { mode: config.WEB_BUILD_MODE });
const mobileBuildService = new MobileBuildService(__dirname, { mode: config.WEB_BUILD_MODE });
const installStateService = new InstallStateService({
  appRoot: __dirname,
  dataRoot: config.AGENT_COCKPIT_DATA_DIR,
});
const updateService = new UpdateService(__dirname, {
  webBuildService,
  mobileBuildService,
  dataRoot: config.AGENT_COCKPIT_DATA_DIR,
  installStateService,
});
const dataMigrationService = new DataMigrationService({
  dataRoot: config.AGENT_COCKPIT_DATA_DIR,
  authDataDir: config.AUTH_DATA_DIR,
  appVersion: require(path.join(__dirname, 'package.json')).version,
});
const installDoctorService = new InstallDoctorService({
  appRoot: __dirname,
  dataRoot: config.AGENT_COCKPIT_DATA_DIR,
  installStateService,
  updateService,
});
const chatResult = createChatRouter({ chatService, backendRegistry, updateService, dataMigrationService, installStateService, installDoctorService, cliUpdateService, claudePlanUsageService, kiroPlanUsageService, codexPlanUsageService });
const { router: chatRouter, shutdown: chatShutdown, activeStreams, setWsFunctions } = chatResult;
app.use('/api/chat', chatRouter);

// V2 is the default UI. Express serves the built Vite output at /v2/.
app.get('/', (_req: Request, res: Response): void => { res.redirect('/v2/'); });

const v2BuildDir = webBuildService.getBuildDir();
const mobileBuildDir = mobileBuildService.getBuildDir();
app.use('/v2/src', (_req: Request, res: Response): void => {
  res.status(404).send('Not found');
});
app.use('/v2', express.static(v2BuildDir));
app.get('/v2/*', (_req: Request, res: Response): void => {
  res.sendFile(path.join(v2BuildDir, 'index.html'));
});
app.use('/mobile', express.static(mobileBuildDir));

app.use(express.static(path.join(__dirname, 'public')));

// Port guard — prevent orphan processes and port conflicts
function checkPort(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const tester = net.createServer()
      .once('error', () => resolve(false))
      .once('listening', () => { tester.close(() => resolve(true)); })
      .listen(port);
  });
}

// Initialize workspace storage and run any pending migrations
chatService.initialize().then(async () => {
  const reconciledJobs = await chatResult.reconcileInterruptedJobs();
  if (reconciledJobs.interrupted > 0 || reconciledJobs.removed > 0) {
    console.log(`[startup] Reconciled stream jobs: interrupted=${reconciledJobs.interrupted} removed=${reconciledJobs.removed}`);
  }

  const portFree = await checkPort(config.PORT);
  if (!portFree) {
    console.error(
      `[FATAL] Port ${config.PORT} is already in use. ` +
      `Use pm2 to manage this server: npx pm2 restart <app-name>`
    );
    process.exit(1);
  }

  const webBuild = await webBuildService.ensureBuilt();
  if (webBuild.skipped) {
    console.log(`[web] V2 build preflight skipped (mode=${webBuild.mode})`);
  } else if (webBuild.didBuild) {
    console.log(`[web] V2 build completed at ${webBuild.marker?.builtAt || 'unknown time'}`);
  } else if (webBuild.error) {
    console.warn(`[web] V2 build failed; serving previous build: ${webBuild.error}`);
  } else {
    console.log('[web] V2 build is fresh');
  }

  const mobileBuild = await mobileBuildService.ensureBuilt();
  if (mobileBuild.skipped) {
    console.log(`[mobile] PWA build preflight skipped (mode=${mobileBuild.mode})`);
  } else if (mobileBuild.didBuild) {
    console.log(`[mobile] PWA build completed at ${mobileBuild.marker?.builtAt || 'unknown time'}`);
  } else if (mobileBuild.error) {
    console.warn(`[mobile] PWA build failed; serving previous build: ${mobileBuild.error}`);
  } else {
    console.log('[mobile] PWA build is fresh');
  }

  updateService.start();
  cliUpdateService.start(() => chatService.getSettings());
  chatResult.kbDreamScheduler.start();
  chatResult.workspaceContextScheduler.start();
  chatResult.routinesScheduler.start();

  // Load last-persisted Claude plan usage snapshot, then fire-and-forget
  // the first refresh. Further refreshes happen opportunistically after
  // each Claude Code assistant turn; both paths respect a 10-min floor.
  claudePlanUsageService.init().then(() => {
    void claudePlanUsageService.maybeRefresh('server-start');
  }).catch((err: unknown) => {
    console.warn('[claudePlanUsage] init failed:', (err as Error).message);
  });

  // Same pattern for Kiro. Reads the kiro-cli SQLite store read-only to
  // pick up the IdC access token + CodeWhisperer profile ARN, then calls
  // AmazonCodeWhispererService.GetUsageLimits directly. Skipped silently
  // if kiro-cli isn't installed or the access token has rotated out.
  kiroPlanUsageService.init().then(() => {
    void kiroPlanUsageService.maybeRefresh('server-start');
  }).catch((err: unknown) => {
    console.warn('[kiroPlanUsage] init failed:', (err as Error).message);
  });

  // Same pattern for Codex. Spawns a one-shot `codex app-server` and
  // calls `account/read` + `account/rateLimits/read` over JSON-RPC,
  // then kills the process. Skipped silently if `codex` isn't on PATH.
  codexPlanUsageService.init().then(() => {
    void codexPlanUsageService.maybeRefresh('server-start');
  }).catch((err: unknown) => {
    console.warn('[codexPlanUsage] init failed:', (err as Error).message);
  });

  // Detect LibreOffice in the background — used by the KB PPTX ingestion
  // path when `Settings.knowledgeBase.convertSlidesToImages` is enabled.
  // Non-fatal: if detection fails or LibreOffice is missing, we log and
  // the KB feature falls back to text-only extraction at ingest time.
  detectLibreOffice().then((status) => {
    if (status.available) {
      console.log(`[kb] LibreOffice detected at ${status.binaryPath}`);
    } else {
      console.log('[kb] LibreOffice not found (optional — required only for PPTX slide-to-image conversion)');
    }
  }).catch((err: unknown) => {
    console.warn('[kb] LibreOffice detection failed:', (err as Error).message);
  });

  // Detect Pandoc in the background — required by the KB DOCX ingestion
  // path. Unlike LibreOffice this isn't optional: without pandoc, DOCX
  // uploads are rejected at the route level with install instructions.
  // We still start the server so the rest of the app works, and surface
  // the missing-binary state via the `/kb/pandoc-status` endpoint.
  detectPandoc().then((status) => {
    if (status.available) {
      console.log(`[kb] Pandoc detected at ${status.binaryPath}${status.version ? ` (v${status.version})` : ''}`);
    } else {
      console.log('[kb] Pandoc not found — DOCX uploads will be rejected until pandoc is installed (https://pandoc.org/installing.html)');
    }
  }).catch((err: unknown) => {
    console.warn('[kb] Pandoc detection failed:', (err as Error).message);
  });

  const server = app.listen(config.PORT, () => {
    console.log(`Agent Cockpit running on port ${config.PORT}`);
  });

  // Attach WebSocket server for bidirectional streaming
  const wsFns = attachWebSocket(server, {
    sessionStore,
    sessionSecret: config.SESSION_SECRET,
    activeStreams,
    abortStream: chatResult.abortActiveStream,
  });
  setWsFunctions(wsFns);

  async function shutdown(signal: string) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[shutdown] Received ${signal}, shutting down gracefully...`);

    const forceExitTimer = setTimeout(() => {
      console.error('[shutdown] Forcing exit after 10s timeout');
      process.exit(1);
    }, 10000);
    forceExitTimer.unref();
    const httpClosed = new Promise<void>(resolve => {
      server.close(() => {
        console.log('[shutdown] HTTP server closed');
        resolve();
      });
    });

    await chatShutdown();
    await backendRegistry.shutdownAll({ permanent: true });
    wsFns.shutdown();
    await httpClosed;
    clearTimeout(forceExitTimer);
    process.exit(0);
  }

  process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
  process.on('SIGINT', () => { void shutdown('SIGINT'); });
}).catch(err => {
  console.error('[startup] Fatal initialization error:', err);
  process.exit(1);
});
