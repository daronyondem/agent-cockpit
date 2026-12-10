import { UsageProjection } from './usageProjection.ts';
import { CopilotUsageDetails } from './chat/copilotUsage.jsx';
import { GrokBillingSection } from './chat/grokBillingSection.jsx';
import { CortexTokenCard } from './chat/cortexUsage.jsx';
import { AntigravityTokenCard } from './chat/antigravityUsage.jsx';
import { isUsageCostUnavailable, usageTokenTotal as _usageTotalTokens } from '../../../src/contracts/usagePresentation';
/* ============================================================
   ContextChip renderers — per-CLI registry

   Each backend ID maps to a renderer with two methods:
     renderChipText(usage)   → string shown inside the top-bar chip,
                                or null to hide the chip entirely.
     renderTooltipCard(usage) → ReactNode rendered inside <Tip variant="stat">.

   Unknown backend IDs fall through to DEFAULT_CHIP_RENDERER so new
   CLIs get a safe, generic chip+tooltip until they register their own.

   Exports: getChipRenderer(backendId).
   ============================================================ */

function _fmtTokensShort(n){
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + 'M';
  if (n >= 1_000)     return (n / 1_000).toFixed(1) + 'k';
  return String(n);
}
function _fmtCost(c){
  return c.toFixed(c >= 1 ? 2 : 4);
}
function _costChipSuffix(usage){
  const cost = Number(usage && usage.costUsd) || 0;
  const estimated = Number(usage && usage.estimatedCostUsd) || 0;
  return cost > 0 ? `$${_fmtCost(cost)}` : estimated > 0 ? `est $${Math.ceil(estimated)}` : '';
}
function _withCostSuffix(base, usage){
  const suffix = _costChipSuffix(usage);
  return base ? (suffix ? `${base} · ${suffix}` : base) : (suffix || null);
}
function _fmtInt(n){
  return (n || 0).toLocaleString();
}
function _usageFreshTokens(usage){
  if (!usage) return 0;
  return (usage.inputTokens || 0) + (usage.outputTokens || 0);
}

/* Plan-tier labels arrive as `default_claude_max_20x` / `default_claude_pro`
   etc. Strip the prefix, then title-case the remainder so "max_20x" renders
   as "Max 20x". Unknown tiers fall through to the same treatment. */
function _humanizeTier(tier){
  if (!tier) return 'Plan';
  const stripped = String(tier).replace(/^default_claude_/, '').replace(/_/g, ' ').trim();
  if (!stripped) return 'Plan';
  return stripped.replace(/\b\w/g, c => c.toUpperCase());
}

const RATE_LIMIT_LABELS = {
  five_hour: '5h session',
  seven_day: 'Weekly total',
  seven_day_opus: 'Weekly Opus',
  seven_day_sonnet: 'Weekly Sonnet',
  seven_day_oauth_apps: 'Weekly API apps',
};

/* Anthropic ships new rate-limit buckets under codenames
   (seven_day_omelette, iguana_necktie, etc.) before they land with a
   stable name. Fall back to a derived label rather than hiding unknown
   keys so the user still sees them. */
function _deriveRateLimitLabel(key){
  if (RATE_LIMIT_LABELS[key]) return RATE_LIMIT_LABELS[key];
  const core = String(key)
    .replace(/^seven_day_/, '')
    .replace(/^five_hour_/, '')
    .replace(/_/g, ' ')
    .trim();
  const titled = core.replace(/\b\w/g, c => c.toUpperCase());
  if (key.startsWith('seven_day_')) return 'Weekly ' + titled;
  if (key.startsWith('five_hour_')) return '5h ' + titled;
  return titled || key;
}

function _formatResetAt(iso){
  if (!iso) return '';
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return '';
  const diff = then - Date.now();
  if (diff <= 0) return 'resets now';
  const m = Math.floor(diff / 60000);
  if (m < 60) return `resets in ${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `resets in ${h}h`;
  return `resets in ${Math.floor(h / 24)}d`;
}

function _formatFetchedAt(iso){
  if (!iso) return 'never';
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return 'never';
  const diff = Date.now() - then;
  if (diff < 60_000) return 'just now';
  const m = Math.floor(diff / 60000);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function _planUsageSourceLabel(source){
  if (source === 'oauth-file') return 'OAuth file';
  if (source === 'oauth-keychain') return 'Keychain';
  if (source === 'cli-usage') return 'Claude CLI';
  return null;
}

function _planUsageIdentityLabel(identity){
  if (!identity) return null;
  const primary = identity.email || identity.organization || identity.loginMethod || null;
  if (!primary) return null;
  const secondary = primary !== identity.organization && identity.organization ? identity.organization
    : primary !== identity.loginMethod && identity.loginMethod ? identity.loginMethod
    : null;
  return secondary ? `${primary} · ${secondary}` : primary;
}

function _buildRateLimitBars(rateLimits, fetchedAt, stale){
  const out = [];
  const projection = UsageProjection;
  for (const key of Object.keys(rateLimits || {})) {
    if (key === 'extra_usage') continue;
    const v = rateLimits[key];
    if (!v || typeof v.utilization !== 'number') continue;
    const projectionInfo = projection && typeof projection.buildProjection === 'function'
      ? projection.buildProjection({
          actualPct: v.utilization,
          fetchedAt,
          resetAtMs: projection.parseIsoMs(v.resets_at),
          durationMs: projection.durationFromClaudeKey(key),
          stale,
        })
      : null;
    out.push({
      key,
      label: _deriveRateLimitLabel(key),
      pct: v.utilization,
      pctLabel: Math.round(v.utilization) + '%',
      resetLabel: _formatResetAt(v.resets_at),
      projectionLabel: projectionInfo && projectionInfo.label,
      projectionClass: projectionInfo && projectionInfo.className,
    });
  }
  return out;
}

function PlanUsageSection({ data }){
  const bars = _buildRateLimitBars(data.rateLimits, data.fetchedAt, !!data.stale);
  const extra = data.rateLimits ? data.rateLimits.extra_usage : null;
  const tier = _humanizeTier(data.planTier);
  const fetchedLabel = _formatFetchedAt(data.fetchedAt);
  const errored = !!data.lastError;
  const stale = !!data.stale;
  const sourceLabel = _planUsageSourceLabel(data.source);
  const identityLabel = _planUsageIdentityLabel(data.identity);
  const footerColor = errored
    ? 'var(--status-error)'
    : (stale ? 'var(--status-warning)' : 'var(--text-3)');
  return (
    <>
      <div className="tt-section">
        <div className="tt-section-label">Account · {tier}</div>
        {bars.length ? (
          <div className="tt-rows">
            {bars.map(bar => (
              <div key={bar.key} className="tt-bar-wrap">
                <div className="tt-bar-head">
                  <span>{bar.label}</span>
                  <span>
                    <b>{bar.pctLabel}</b>
                    {bar.resetLabel ? <em> · {bar.resetLabel}</em> : null}
                    {bar.projectionLabel ? <em> · {bar.projectionLabel}</em> : null}
                  </span>
                </div>
                <div className={'tt-bar ' + (bar.projectionClass || 'tt-bar-proj-unknown')}>
                  <i style={{width: Math.min(100, Math.max(0, bar.pct)) + '%'}}/>
                </div>
              </div>
            ))}
            {extra && extra.is_enabled ? (
              <div className="tt-kv">
                <span>Extra credits</span>
                <b>
                  {/* Anthropic ships used_credits / monthly_limit as integer
                     cents — 18734 means $187.34, not $18,734. */}
                  ${((extra.used_credits || 0) / 100).toFixed(2)} / ${((extra.monthly_limit || 0) / 100).toFixed(2)}
                  {extra.currency ? <em>{extra.currency}</em> : null}
                </b>
              </div>
            ) : null}
            {identityLabel ? (
              <div className="tt-kv"><span>Signed in</span><b>{identityLabel}</b></div>
            ) : null}
            {sourceLabel ? (
              <div className="tt-kv"><span>Source</span><b>{sourceLabel}</b></div>
            ) : null}
          </div>
        ) : (
          <div className="tt-rows">
            <div style={{fontFamily: 'var(--mono-font)', fontSize: 11, color: 'var(--text-3)'}}>
              No usage data yet.
            </div>
            {identityLabel ? (
              <div className="tt-kv"><span>Signed in</span><b>{identityLabel}</b></div>
            ) : null}
            {sourceLabel ? (
              <div className="tt-kv"><span>Source</span><b>{sourceLabel}</b></div>
            ) : null}
          </div>
        )}
      </div>
      <div className="tt-section" style={{padding: '6px 14px 8px'}}>
        <span style={{fontFamily: 'var(--mono-font)', fontSize: 10, color: footerColor}}>
          {errored ? `Last update failed · ` : `Updated `}{fetchedLabel}
        </span>
      </div>
    </>
  );
}

function ClaudeCodeTokenCard({ usage, planUsage }){
  const input      = usage.inputTokens      || 0;
  const output     = usage.outputTokens     || 0;
  const cacheRead  = usage.cacheReadTokens  || 0;
  const cacheWrite = usage.cacheWriteTokens || 0;
  const freshTotal = _usageFreshTokens(usage);
  const total      = _usageTotalTokens(usage);
  const costSuffix = _costChipSuffix(usage);
  return (
    <>
      <div className="tt-header">
        <span className="tt-eye">Session usage</span>
      </div>
      <h4 className="tt-h">
        {_fmtTokensShort(total)} tokens
        {freshTotal > 0 && freshTotal !== total ? (
          <span className="u-dim"> · {_fmtTokensShort(freshTotal)} fresh</span>
        ) : null}
        {costSuffix ? <span className="u-dim"> · {costSuffix}</span> : null}
      </h4>
      <div className="tt-section">
        <div className="tt-section-label">Breakdown</div>
        <div className="tt-rows">
          <div className="tt-kv"><span>Fresh input</span><b>{_fmtInt(input)}</b></div>
          <div className="tt-kv"><span>Output</span><b>{_fmtInt(output)}</b></div>
          {cacheRead > 0 && (
            <div className="tt-kv"><span>Cache read</span><b>{_fmtInt(cacheRead)}</b></div>
          )}
          {cacheWrite > 0 && (
            <div className="tt-kv"><span>Cache write</span><b>{_fmtInt(cacheWrite)}</b></div>
          )}
        </div>
      </div>
      {planUsage ? <PlanUsageSection data={planUsage}/> : null}
    </>
  );
}

function _formatResetDate(epochSeconds){
  if (typeof epochSeconds !== 'number' || !Number.isFinite(epochSeconds)) return '';
  const d = new Date(epochSeconds * 1000);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function _fmtCredits(n){
  if (typeof n !== 'number' || !Number.isFinite(n)) return '0';
  if (n >= 1000) return n.toLocaleString(undefined, { maximumFractionDigits: 0 });
  if (n >= 10)   return n.toFixed(0);
  return n.toFixed(2);
}

function _humanizeSubscriptionTitle(title){
  if (!title || typeof title !== 'string') return 'Plan';
  return title
    .split(/\s+/)
    .filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

function KiroPlanUsageSection({ data }){
  const usage = data && data.usage;
  const sub = usage && usage.subscription;
  const breakdown = usage && usage.breakdown;
  const tier = _humanizeSubscriptionTitle(sub && sub.subscriptionTitle);
  const fetchedLabel = _formatFetchedAt(data && data.fetchedAt);
  const errored = !!(data && data.lastError);
  const stale = !!(data && data.stale);
  const footerColor = errored
    ? 'var(--status-error)'
    : (stale ? 'var(--status-warning)' : 'var(--text-3)');

  const used = breakdown && typeof breakdown.currentUsageWithPrecision === 'number'
    ? breakdown.currentUsageWithPrecision
    : (breakdown && breakdown.currentUsage);
  const limit = breakdown && typeof breakdown.usageLimitWithPrecision === 'number'
    ? breakdown.usageLimitWithPrecision
    : (breakdown && breakdown.usageLimit);
  const pct = (typeof used === 'number' && typeof limit === 'number' && limit > 0)
    ? Math.min(100, Math.max(0, (used / limit) * 100))
    : null;
  const unitLabel = breakdown && breakdown.displayNamePlural || 'Credits';
  const resetLabel = breakdown && typeof breakdown.nextDateReset === 'number'
    ? `resets ${_formatResetDate(breakdown.nextDateReset)}`
    : (usage && typeof usage.nextDateReset === 'number' ? `resets ${_formatResetDate(usage.nextDateReset)}` : '');

  const overageEnabled = usage && usage.overageStatus === 'ENABLED';
  const hasOverage = !!(breakdown && typeof breakdown.currentOveragesWithPrecision === 'number'
    && breakdown.currentOveragesWithPrecision > 0);
  const overageCount = breakdown && (typeof breakdown.currentOveragesWithPrecision === 'number'
    ? breakdown.currentOveragesWithPrecision : breakdown.currentOverages) || 0;
  const overageCharges = breakdown && typeof breakdown.overageCharges === 'number'
    ? breakdown.overageCharges : 0;
  const bonuses = breakdown && Array.isArray(breakdown.bonuses) ? breakdown.bonuses : [];

  return (
    <>
      <div className="tt-section">
        <div className="tt-section-label">Account · {tier}</div>
        {breakdown ? (
          <div className="tt-rows">
            <div className="tt-bar-wrap">
              <div className="tt-bar-head">
                <span>{unitLabel}</span>
                <span>
                  <b>{_fmtCredits(used)} / {_fmtCredits(limit)}</b>
                  {resetLabel ? <em> · {resetLabel}</em> : null}
                </span>
              </div>
              {pct != null ? (
                <div className="tt-bar"><i style={{width: pct + '%'}}/></div>
              ) : null}
            </div>
            {overageEnabled ? (
              <div className="tt-kv">
                <span>Overage</span>
                <b>
                  {hasOverage
                    ? <>{_fmtCredits(overageCount)} {unitLabel.toLowerCase()} · ${overageCharges.toFixed(2)}</>
                    : <>Enabled · none used</>}
                </b>
              </div>
            ) : null}
            {bonuses.length > 0 ? (
              <div className="tt-kv">
                <span>Bonus credits</span>
                <b>{bonuses.length}</b>
              </div>
            ) : null}
          </div>
        ) : (
          <div style={{fontFamily: 'var(--mono-font)', fontSize: 11, color: 'var(--text-3)'}}>
            No usage data yet.
          </div>
        )}
      </div>
      <div className="tt-section" style={{padding: '6px 14px 8px'}}>
        <span style={{fontFamily: 'var(--mono-font)', fontSize: 10, color: footerColor}}>
          {errored ? `Last update failed · ` : `Updated `}{fetchedLabel}
        </span>
      </div>
    </>
  );
}

function KiroTokenCard({ usage, planUsage }){
  const input  = usage.inputTokens  || 0;
  const output = usage.outputTokens || 0;
  const total  = input + output;
  const pctRaw = typeof usage.contextUsagePercentage === 'number' ? usage.contextUsagePercentage : null;
  const pct    = pctRaw == null ? 0 : pctRaw;
  const pctStr = pct.toFixed(2) + '%';
  const costSuffix = _costChipSuffix(usage);
  return (
    <>
      <div className="tt-header">
        <span className="tt-eye">Session usage</span>
      </div>
      <h4 className="tt-h">
        {pctRaw != null ? <>{pctStr} context</> : total > 0 ? <>{_fmtTokensShort(total)} tokens</> : <>Session usage</>}
        {pctRaw != null && total > 0 ? (
          <span className="u-dim"> · {_fmtTokensShort(total)} tokens</span>
        ) : null}
        {costSuffix ? <span className="u-dim"> · {costSuffix}</span> : null}
      </h4>
      {pctRaw != null ? (
        <div className="tt-section">
          <div className="tt-section-label">Context window</div>
          <div className="tt-bar-wrap">
            <div className="tt-bar-head">
              <span><b>{pctStr}</b> <em>used</em></span>
            </div>
            <div className="tt-bar"><i style={{width: Math.min(100, Math.max(0, pct)) + '%'}}/></div>
          </div>
        </div>
      ) : null}
      {total > 0 ? (
        <div className="tt-section">
          <div className="tt-section-label">Tokens</div>
          <div className="tt-rows">
            <div className="tt-kv"><span>Input</span><b>{_fmtInt(input)}</b></div>
            <div className="tt-kv"><span>Output</span><b>{_fmtInt(output)}</b></div>
          </div>
        </div>
      ) : null}
      {planUsage ? <KiroPlanUsageSection data={planUsage}/> : null}
    </>
  );
}

/* Codex `planType` is one of `free | go | plus | pro | prolite | team |
   self_serve_business_usage_based | business |
   enterprise_cbp_usage_based | enterprise | edu | unknown`. Title-case
   each underscore-separated word; collapse the verbose business/enterprise
   strings to their tier name + the `Usage-based` suffix. */
function _humanizeCodexPlan(planType){
  if (!planType || typeof planType !== 'string') return 'Plan';
  const map = {
    'self_serve_business_usage_based': 'Business · Usage-based',
    'enterprise_cbp_usage_based': 'Enterprise · Usage-based',
  };
  if (map[planType]) return map[planType];
  return planType.split('_').filter(Boolean)
    .map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
    .join(' ');
}

/* Codex windows arrive as `windowDurationMins` so we can name them by
   duration instead of relying on key ordering. 300 → "5h session";
   10080 (60 × 24 × 7) → "Weekly". Unknown durations get a derived
   "<N>h"/"<N>d" label so future buckets still render. */
function _codexWindowLabel(mins){
  if (mins === 300) return '5h session';
  if (mins === 10080) return 'Weekly';
  if (typeof mins !== 'number' || !Number.isFinite(mins) || mins <= 0) return 'Limit';
  if (mins < 60) return `${mins}m window`;
  if (mins < 1440) return `${Math.round(mins / 60)}h window`;
  return `${Math.round(mins / 1440)}d window`;
}

/* Codex `resetsAt` is epoch *seconds*, not millis like Claude's ISO
   strings. Convert before measuring distance. */
function _formatResetAtEpoch(epochSeconds){
  if (typeof epochSeconds !== 'number' || !Number.isFinite(epochSeconds)) return '';
  const diff = epochSeconds * 1000 - Date.now();
  if (diff <= 0) return 'resets now';
  const m = Math.floor(diff / 60000);
  if (m < 60) return `resets in ${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `resets in ${h}h`;
  return `resets in ${Math.floor(h / 24)}d`;
}

function _buildCodexBars(rateLimits, fetchedAt, stale){
  const out = [];
  const projection = UsageProjection;
  const windows = [
    { key: 'primary', win: rateLimits && rateLimits.primary },
    { key: 'secondary', win: rateLimits && rateLimits.secondary },
  ];
  for (const { key, win } of windows) {
    if (!win || typeof win.usedPercent !== 'number') continue;
    const durationMs = typeof win.windowDurationMins === 'number' && Number.isFinite(win.windowDurationMins)
      ? win.windowDurationMins * 60 * 1000
      : null;
    const projectionInfo = projection && typeof projection.buildProjection === 'function'
      ? projection.buildProjection({
          actualPct: win.usedPercent,
          fetchedAt,
          resetAtMs: projection.epochSecondsToMs(win.resetsAt),
          durationMs,
          stale,
        })
      : null;
    out.push({
      key,
      label: _codexWindowLabel(win.windowDurationMins),
      pct: win.usedPercent,
      pctLabel: Math.round(win.usedPercent) + '%',
      resetLabel: _formatResetAtEpoch(win.resetsAt),
      projectionLabel: projectionInfo && projectionInfo.label,
      projectionClass: projectionInfo && projectionInfo.className,
    });
  }
  return out;
}

function CodexPlanUsageSection({ data }){
  const rateLimits = data && data.rateLimits;
  const account = data && data.account;
  // `account.planType` and `rateLimits.planType` agree in practice, but
  // prefer account since it's the authoritative source. Fall back to
  // rate-limits if a credentials race left account null.
  const planType = (account && account.planType) || (rateLimits && rateLimits.planType) || null;
  const tier = _humanizeCodexPlan(planType);
  const fetchedLabel = _formatFetchedAt(data && data.fetchedAt);
  const errored = !!(data && data.lastError);
  const stale = !!(data && data.stale);
  const bars = _buildCodexBars(rateLimits, data && data.fetchedAt, stale);
  const credits = rateLimits && rateLimits.credits;
  const showCredits = !!(credits && credits.hasCredits);
  const footerColor = errored
    ? 'var(--status-error)'
    : (stale ? 'var(--status-warning)' : 'var(--text-3)');
  return (
    <>
      <div className="tt-section">
        <div className="tt-section-label">Account · {tier}</div>
        {bars.length ? (
          <div className="tt-rows">
            {bars.map(bar => (
              <div key={bar.key} className="tt-bar-wrap">
                <div className="tt-bar-head">
                  <span>{bar.label}</span>
                  <span>
                    <b>{bar.pctLabel}</b>
                    {bar.resetLabel ? <em> · {bar.resetLabel}</em> : null}
                    {bar.projectionLabel ? <em> · {bar.projectionLabel}</em> : null}
                  </span>
                </div>
                <div className={'tt-bar ' + (bar.projectionClass || 'tt-bar-proj-unknown')}>
                  <i style={{width: Math.min(100, Math.max(0, bar.pct)) + '%'}}/>
                </div>
              </div>
            ))}
            {showCredits ? (
              <div className="tt-kv">
                <span>Credits</span>
                <b>{credits.unlimited ? 'Unlimited' : (credits.balance || '0')}</b>
              </div>
            ) : null}
          </div>
        ) : (
          <div style={{fontFamily: 'var(--mono-font)', fontSize: 11, color: 'var(--text-3)'}}>
            No usage data yet.
          </div>
        )}
      </div>
      <div className="tt-section" style={{padding: '6px 14px 8px'}}>
        <span style={{fontFamily: 'var(--mono-font)', fontSize: 10, color: footerColor}}>
          {errored ? `Last update failed · ` : `Updated `}{fetchedLabel}
        </span>
      </div>
    </>
  );
}

function CodexTokenCard({ usage, planUsage }){
  const input      = usage.inputTokens      || 0;
  const output     = usage.outputTokens     || 0;
  const cacheRead  = usage.cacheReadTokens  || 0;
  const cacheWrite = usage.cacheWriteTokens || 0;
  const freshTotal = _usageFreshTokens(usage);
  const total      = _usageTotalTokens(usage);
  const pctRaw = typeof usage.contextUsagePercentage === 'number' ? usage.contextUsagePercentage : null;
  const pct    = pctRaw == null ? 0 : pctRaw;
  const pctStr = pct.toFixed(2) + '%';
  const costSuffix = _costChipSuffix(usage);
  return (
    <>
      <div className="tt-header">
        <span className="tt-eye">Session usage</span>
      </div>
      <h4 className="tt-h">
        {pctRaw != null ? <>{pctStr} context</> : total > 0 ? <>{_fmtTokensShort(total)} tokens</> : <>Session usage</>}
        {pctRaw != null && total > 0 ? (
          <span className="u-dim"> · {_fmtTokensShort(total)} tokens</span>
        ) : null}
        {freshTotal > 0 && freshTotal !== total ? (
          <span className="u-dim"> · {_fmtTokensShort(freshTotal)} fresh</span>
        ) : null}
        {costSuffix ? <span className="u-dim"> · {costSuffix}</span> : null}
      </h4>
      {pctRaw != null ? (
        <div className="tt-section">
          <div className="tt-section-label">Context window</div>
          <div className="tt-bar-wrap">
            <div className="tt-bar-head">
              <span><b>{pctStr}</b> <em>used</em></span>
            </div>
            <div className="tt-bar"><i style={{width: Math.min(100, Math.max(0, pct)) + '%'}}/></div>
          </div>
        </div>
      ) : null}
      {total > 0 || cacheRead > 0 ? (
        <div className="tt-section">
          <div className="tt-section-label">Tokens</div>
          <div className="tt-rows">
            <div className="tt-kv"><span>Fresh input</span><b>{_fmtInt(input)}</b></div>
            <div className="tt-kv"><span>Output</span><b>{_fmtInt(output)}</b></div>
            {cacheRead > 0 && (
              <div className="tt-kv"><span>Cache read</span><b>{_fmtInt(cacheRead)}</b></div>
            )}
            {cacheWrite > 0 && (
              <div className="tt-kv"><span>Cache write</span><b>{_fmtInt(cacheWrite)}</b></div>
            )}
          </div>
        </div>
      ) : null}
      {planUsage ? <CodexPlanUsageSection data={planUsage}/> : null}
    </>
  );
}

function DefaultTokenCard({ usage }){
  const input  = usage.inputTokens  || 0;
  const output = usage.outputTokens || 0;
  const total  = _usageTotalTokens(usage);
  const costSuffix = _costChipSuffix(usage);
  return (
    <>
      <div className="tt-header">
        <span className="tt-eye">Session usage</span>
      </div>
      <h4 className="tt-h">
        {total > 0 ? <>{_fmtTokensShort(total)} tokens</> : <>Session usage</>}
        {costSuffix ? <span className="u-dim"> · {costSuffix}</span> : null}
      </h4>
      {total > 0 ? (
        <div className="tt-section">
          <div className="tt-section-label">Tokens</div>
          <div className="tt-rows">
            <div className="tt-kv"><span>Input</span><b>{_fmtInt(input)}</b></div>
            <div className="tt-kv"><span>Output</span><b>{_fmtInt(output)}</b></div>
            {usage.cacheReadTokens > 0 ? <div className="tt-kv"><span>Cache read</span><b>{_fmtInt(usage.cacheReadTokens)}</b></div> : null}
            {usage.cacheWriteTokens > 0 ? <div className="tt-kv"><span>Cache write</span><b>{_fmtInt(usage.cacheWriteTokens)}</b></div> : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

const CHIP_RENDERERS = {
  'antigravity': {
    renderChipText(usage){
      const total = _usageTotalTokens(usage);
      const context = usage.contextUsagePercentage;
      const base = context === undefined ? `${_fmtTokensShort(total)} tokens` : `${context.toFixed(2)}% context · ${_fmtTokensShort(total)} tokens`;
      return isUsageCostUnavailable(usage, 'antigravity') ? `${base} · cost n/a` : _withCostSuffix(base, usage);
    },
    renderTooltipCard(usage){ return <AntigravityTokenCard usage={usage}/>; },
  },
  'cortex-code': {
    renderChipText(usage){
      const total = _usageTotalTokens(usage);
      const context = usage.contextUsagePercentage;
      const base = context === undefined ? `${_fmtTokensShort(total)} tokens` : `${context.toFixed(2)}% context · ${_fmtTokensShort(total)} tokens`;
      return isUsageCostUnavailable(usage, 'cortex-code') ? `${base} · cost n/a` : _withCostSuffix(base, usage);
    },
    renderTooltipCard(usage){ return <CortexTokenCard usage={usage}/>; },
  },
  'copilot': {
    renderChipText(usage) { return CHIP_RENDERERS.codex.renderChipText({ ...usage, costUsd: 0, estimatedCostUsd: 0 }) || 'Copilot usage'; },
    renderTooltipCard(usage, opts) { return <><CodexTokenCard usage={{ ...usage, costUsd: 0, estimatedCostUsd: 0 }}/><CopilotUsageDetails usage={usage} quota={opts?.planUsage}/></>; },
  },
  'grok-build': {
    renderChipText(usage){ return CHIP_RENDERERS.codex.renderChipText(usage); },
    renderTooltipCard(usage, opts){ return <><DefaultTokenCard usage={usage}/><GrokBillingSection data={opts && opts.planUsage}/></>; },
  },
  'claude-code': {
    renderChipText(usage){
      const total = _usageTotalTokens(usage);
      return _withCostSuffix(total > 0 ? _fmtTokensShort(total) : '', usage);
    },
    renderTooltipCard(usage, opts){
      return <ClaudeCodeTokenCard usage={usage} planUsage={opts && opts.planUsage}/>;
    },
  },
  'claude-code-interactive': {
    renderChipText(usage){
      return CHIP_RENDERERS['claude-code'].renderChipText(usage);
    },
    renderTooltipCard(usage, opts){
      return CHIP_RENDERERS['claude-code'].renderTooltipCard(usage, opts);
    },
  },
  'kiro': {
    renderChipText(usage){
      const total = (usage.inputTokens || 0) + (usage.outputTokens || 0);
      const pct   = typeof usage.contextUsagePercentage === 'number' ? usage.contextUsagePercentage : null;
      const tokensLabel = total > 0 ? _fmtTokensShort(total) : '';
      const base = pct != null && tokensLabel ? `${pct.toFixed(2)}% context · ${tokensLabel}`
        : pct != null ? `${pct.toFixed(2)}% context`
        : tokensLabel;
      return _withCostSuffix(base, usage);
    },
    renderTooltipCard(usage, opts){
      return <KiroTokenCard usage={usage} planUsage={opts && opts.planUsage}/>;
    },
  },
  'codex': {
    renderChipText(usage){
      const total = _usageTotalTokens(usage);
      const pct   = typeof usage.contextUsagePercentage === 'number' ? usage.contextUsagePercentage : null;
      const tokensLabel = total > 0 ? _fmtTokensShort(total) : '';
      const base = pct != null && tokensLabel ? `${pct.toFixed(2)}% context · ${tokensLabel}`
        : pct != null ? `${pct.toFixed(2)}% context`
        : tokensLabel;
      return _withCostSuffix(base, usage);
    },
    renderTooltipCard(usage, opts){
      return <CodexTokenCard usage={usage} planUsage={opts && opts.planUsage}/>;
    },
  },
};

const DEFAULT_CHIP_RENDERER = {
  renderChipText(usage){
    const total = (usage.inputTokens || 0) + (usage.outputTokens || 0);
    return _withCostSuffix(total > 0 ? _fmtTokensShort(total) : '', usage);
  },
  renderTooltipCard(usage){ return <DefaultTokenCard usage={usage}/>; },
};

export function getChipRenderer(backendId){
  return (backendId && CHIP_RENDERERS[backendId]) || DEFAULT_CHIP_RENDERER;
}
