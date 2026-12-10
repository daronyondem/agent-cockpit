import React from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import { Ico } from './icons.jsx';
import { AgentApi } from './api.js';
import { useDialog } from './dialog.jsx';
import { extractFileDeliveries, extractUploadedFiles, streamErrorMessageText } from './chat/messageParsing.ts';

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|svg|bmp|ico)$/i;

function sessionRenderMd(md){
  const raw = marked.parse(String(md || ''), { breaks: true, gfm: true });
  return DOMPurify.sanitize(raw);
}

function basenameOf(filePath){
  return String(filePath || '').split(/[\\/]/).filter(Boolean).pop() || 'file';
}

export function buildSessionReadOnlyFiles(convId, message){
  if (!convId || !message) return { cleanedText: '', files: [] };
  const rawText = typeof message.content === 'string' && message.content
    ? message.content
    : Array.isArray(message.contentBlocks)
      ? message.contentBlocks.filter(b => b && b.type === 'text' && typeof b.content === 'string').map(b => b.content).join('\n\n')
      : '';
  const uploaded = extractUploadedFiles(rawText);
  const deliveries = extractFileDeliveries(uploaded.cleaned);
  const items = [];
  const seen = new Set();

  for (const uploadedPath of uploaded.paths) {
    const filename = basenameOf(uploadedPath);
    const key = `upload:${filename}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const base = 'conversations/' + encodeURIComponent(convId) + '/files/' + encodeURIComponent(filename);
    const isImage = IMAGE_EXT_RE.test(filename);
    items.push({
      key,
      label: filename,
      isImage,
      rawUrl: AgentApi.chatUrl(base),
      downloadUrl: AgentApi.chatUrl(base + '?mode=download'),
      viewPath: isImage ? null : base + '?mode=view',
    });
  }

  const artifacts = [
    ...(Array.isArray(message.artifacts) ? message.artifacts : []),
    ...(Array.isArray(message.contentBlocks) ? message.contentBlocks.filter(b => b && b.type === 'artifact' && b.artifact).map(b => b.artifact) : []),
  ];
  for (const artifact of artifacts) {
    const filename = artifact.filename || basenameOf(artifact.path);
    const key = `artifact:${filename}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const base = 'conversations/' + encodeURIComponent(convId) + '/files/' + encodeURIComponent(filename);
    const isImage = artifact.kind === 'image' || IMAGE_EXT_RE.test(filename);
    items.push({
      key,
      label: artifact.title || filename,
      isImage,
      rawUrl: AgentApi.chatUrl(base),
      downloadUrl: AgentApi.chatUrl(base + '?mode=download'),
      viewPath: isImage ? null : base + '?mode=view',
    });
  }

  for (const deliveryPath of deliveries.files) {
    const filename = basenameOf(deliveryPath);
    if (seen.has(`artifact:${filename}`) || seen.has(`delivery:${deliveryPath}`)) continue;
    seen.add(`delivery:${deliveryPath}`);
    const query = 'conversations/' + encodeURIComponent(convId) + '/workspace-file?path=' + encodeURIComponent(deliveryPath);
    const isImage = IMAGE_EXT_RE.test(filename);
    items.push({
      key: `delivery:${deliveryPath}`,
      label: filename,
      isImage,
      rawUrl: AgentApi.chatUrl(query + '&mode=raw'),
      downloadUrl: AgentApi.chatUrl(query + '&mode=download'),
      viewPath: isImage ? null : query + '&mode=view',
    });
  }

  return { cleanedText: deliveries.cleaned.trim(), files: items };
}

export function SessionsModal({ open, convId, currentSessionNumber = null, currentMessages = null, onClose }){
  const [view, setView] = React.useState('list');
  const [sessions, setSessions] = React.useState(null);
  const [listError, setListError] = React.useState(null);
  const [activeSession, setActiveSession] = React.useState(null);
  const [detailMessages, setDetailMessages] = React.useState(null);
  const [detailError, setDetailError] = React.useState(null);
  const [detailLoading, setDetailLoading] = React.useState(false);
  const [preview, setPreview] = React.useState(null);
  const detailReqRef = React.useRef(0);
  const previewReqRef = React.useRef(0);
  const dialog = useDialog();

  React.useEffect(() => {
    detailReqRef.current += 1;
    previewReqRef.current += 1;
    setPreview(null);
    if (!open || !convId) return;
    let cancelled = false;
    setView('list');
    setSessions(null);
    setListError(null);
    setActiveSession(null);
    setDetailMessages(null);
    setDetailError(null);
    setDetailLoading(false);
    AgentApi.conv.getSessions(convId).then(data => {
      if (cancelled) return;
      setSessions(Array.isArray(data.sessions) ? data.sessions : []);
    }).catch(err => {
      if (cancelled) return;
      setListError(err.message || String(err));
    });
    return () => {
      cancelled = true;
      detailReqRef.current += 1;
      previewReqRef.current += 1;
    };
  }, [open, convId]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (preview) {
          previewReqRef.current += 1;
          setPreview(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose, preview]);

  if (!open) return null;

  async function openSession(session){
    const reqId = ++detailReqRef.current;
    previewReqRef.current += 1;
    setPreview(null);
    setActiveSession(session);
    setView('detail');
    setDetailMessages(null);
    setDetailError(null);
    if (currentSessionNumber != null && session.number === currentSessionNumber && Array.isArray(currentMessages)) {
      setDetailLoading(false);
      setDetailMessages(currentMessages);
      return;
    }
    setDetailLoading(true);
    try {
      const data = await AgentApi.conv.getSessionMessages(convId, session.number);
      if (detailReqRef.current !== reqId) return;
      setDetailMessages(Array.isArray(data.messages) ? data.messages : []);
    } catch (err) {
      if (detailReqRef.current !== reqId) return;
      setDetailError(err.message || String(err));
    } finally {
      if (detailReqRef.current === reqId) setDetailLoading(false);
    }
  }

  function backToList(){
    detailReqRef.current += 1;
    previewReqRef.current += 1;
    setPreview(null);
    setView('list');
    setActiveSession(null);
    setDetailMessages(null);
    setDetailError(null);
    setDetailLoading(false);
  }

  async function openFilePreview(item){
    const reqId = ++previewReqRef.current;
    if (item.isImage) {
      setPreview({ label: item.label, imageUrl: item.rawUrl, downloadUrl: item.downloadUrl, loading: false, content: null, error: null });
      return;
    }
    if (!item.viewPath) {
      setPreview({ label: item.label, imageUrl: null, downloadUrl: item.downloadUrl, loading: false, content: null, error: 'Preview unavailable for this file.' });
      return;
    }
    setPreview({ label: item.label, imageUrl: null, downloadUrl: item.downloadUrl, loading: true, content: null, error: null });
    try {
      const res = await AgentApi.fetch(item.viewPath);
      const data = await res.json();
      if (previewReqRef.current !== reqId) return;
      setPreview({
        label: item.label,
        imageUrl: null,
        downloadUrl: item.downloadUrl,
        loading: false,
        content: typeof data?.content === 'string' ? data.content : '',
        error: null,
      });
    } catch (err) {
      if (previewReqRef.current !== reqId) return;
      setPreview({ label: item.label, imageUrl: null, downloadUrl: item.downloadUrl, loading: false, content: null, error: err.message || String(err) });
    }
  }

  function closePreview(){
    previewReqRef.current += 1;
    setPreview(null);
  }

  async function downloadSession(sessionNumber){
    try {
      window.open(AgentApi.conv.sessionDownloadUrl(convId, sessionNumber), '_blank', 'noopener');
    } catch (err) {
      dialog.alert({
        variant: 'error',
        title: 'Download failed',
        body: err.message || String(err),
      });
    }
  }

  const title = view === 'detail' && activeSession
    ? `Session ${activeSession.number}`
    : 'Session History';

  return (
    <div className="fp-scrim" onClick={onClose}>
      <div className="fp-panel sh-panel" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="fp-head">
          <span className="fp-title">{title}</span>
          <button className="fp-close" type="button" aria-label="Close" title="Close" onClick={onClose}>{Ico.x(14)}</button>
        </div>

        {preview ? (
          <div className="sh-detail-body" role="region" aria-label={`Preview ${preview.label}`}>
            <div className="sh-detail-head">
              <button type="button" className="sh-back-btn" onClick={closePreview}>← Back to Session</button>
              <div className="sh-detail-meta">
                <strong>{preview.label}</strong>
                {preview.downloadUrl ? (
                  <a className="btn ghost sh-item-btn" href={preview.downloadUrl} download={preview.label}>{Ico.download(12)} Download</a>
                ) : null}
              </div>
            </div>
            {preview.loading ? (
              <div className="u-dim" style={{padding:'12px 0', fontSize:13}}>Loading preview…</div>
            ) : preview.error ? (
              <div className="u-err" style={{padding:'12px 0'}}>{preview.error}</div>
            ) : preview.imageUrl ? (
              <div style={{padding:'12px 0'}}><img src={preview.imageUrl} alt={preview.label} style={{maxWidth:'100%', borderRadius:8}}/></div>
            ) : (
              <pre className="u-mono" style={{padding:'12px', overflowX:'auto', fontSize:12, whiteSpace:'pre-wrap'}}>{preview.content}</pre>
            )}
          </div>
        ) : view === 'detail' ? (
          <SessionDetailView
            convId={convId}
            session={activeSession}
            messages={detailMessages}
            loading={detailLoading}
            error={detailError}
            onBack={backToList}
            onDownload={() => activeSession && downloadSession(activeSession.number)}
            onPreviewFile={openFilePreview}
          />
        ) : (
          <SessionListView
            sessions={sessions}
            error={listError}
            onOpen={openSession}
            onDownload={downloadSession}
          />
        )}
      </div>
    </div>
  );
}

function SessionListView({ sessions, error, onOpen, onDownload }){
  if (error) {
    return <div className="sh-body"><div className="u-err" style={{padding:'12px 0'}}>{error}</div></div>;
  }
  if (sessions === null) {
    return <div className="sh-body"><div className="u-dim" style={{padding:'12px 0', fontSize:13}}>Loading…</div></div>;
  }
  if (sessions.length === 0) {
    return <div className="sh-body"><div className="u-dim" style={{padding:'12px 0', fontSize:13}}>No sessions yet.</div></div>;
  }
  return (
    <div className="sh-body">
      <ul className="sh-list">
        {sessions.map(s => (
          <SessionRow key={s.number} session={s} onOpen={onOpen} onDownload={onDownload}/>
        ))}
      </ul>
    </div>
  );
}

function SessionRow({ session, onOpen, onDownload }){
  const started = session.startedAt ? new Date(session.startedAt).toLocaleString() : '';
  const ended = session.endedAt ? new Date(session.endedAt).toLocaleString() : null;
  return (
    <li className="sh-item">
      <div className="sh-item-head">
        <div className="sh-item-title">
          <strong>Session {session.number}</strong>
          {session.isCurrent ? <span className="sh-pill sh-pill-current">Current</span> : null}
        </div>
        <div className="sh-item-actions">
          <button
            type="button"
            className="btn ghost sh-item-btn"
            title="Download as markdown"
            onClick={(e) => { e.stopPropagation(); onDownload(session.number); }}
          >{Ico.download(12)} Download</button>
          <button
            type="button"
            className="btn sh-item-btn"
            onClick={(e) => { e.stopPropagation(); onOpen(session); }}
          >View</button>
        </div>
      </div>
      {session.summary ? <div className="sh-item-summary">{session.summary}</div> : null}
      <div className="sh-item-meta u-dim">
        Started: {started}
        {ended ? <> &middot; Ended: {ended}</> : null}
        {typeof session.messageCount === 'number' ? <> &middot; {session.messageCount} messages</> : null}
      </div>
    </li>
  );
}

function SessionDetailView({ convId, session, messages, loading, error, onBack, onDownload, onPreviewFile }){
  const dateLabel = React.useMemo(() => {
    if (!messages || messages.length === 0) return '';
    const ts = messages[0].timestamp;
    if (!ts) return '';
    try {
      return new Date(ts).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    } catch { return ''; }
  }, [messages]);

  return (
    <>
      <div className="sh-detail-head">
        <button type="button" className="sh-back-btn" onClick={onBack}>← Back to Session List</button>
        {session ? (
          <div className="sh-detail-meta">
            {dateLabel ? <span className="u-dim">{dateLabel}</span> : null}
            <button
              type="button"
              className="btn ghost sh-item-btn"
              onClick={onDownload}
              title="Download as markdown"
            >{Ico.download(12)} Download</button>
          </div>
        ) : null}
      </div>
      <div className="sh-detail-body">
        {error ? (
          <div className="u-err" style={{padding:'12px 0'}}>{error}</div>
        ) : loading || messages === null ? (
          <div className="u-dim" style={{padding:'12px 0', fontSize:13}}>Loading…</div>
        ) : messages.length === 0 ? (
          <div className="u-dim" style={{padding:'12px 0', fontSize:13}}>No messages in this session.</div>
        ) : (
          messages.map((m, i) => <SessionMessageRow key={m.id || i} convId={convId} message={m} onPreviewFile={onPreviewFile}/>)
        )}
      </div>
    </>
  );
}

function SessionMessageRow({ convId, message, onPreviewFile }){
  const isUser = message.role === 'user';
  const isSystem = message.role === 'system';
  const roleLabel = isUser ? 'You' : isSystem ? 'System' : 'Assistant';
  const { cleanedText, files } = React.useMemo(() => buildSessionReadOnlyFiles(convId, message), [convId, message]);
  const html = React.useMemo(() => cleanedText ? sessionRenderMd(cleanedText) : '', [cleanedText]);
  const streamErr = streamErrorMessageText(message);
  return (
    <div className={"sh-msg" + (isUser ? " sh-msg-user" : " sh-msg-assistant")}>
      <div className="sh-msg-role">
        {roleLabel}
        {!isUser && !isSystem && message.backend ? <span className="sh-msg-backend u-dim">{message.backend}</span> : null}
      </div>
      {html ? <div className="sh-msg-body prose" dangerouslySetInnerHTML={{ __html: html }}/> : null}
      {files.length > 0 ? (
        <div className="file-cards" style={{marginTop: html ? 8 : 0}}>
          {files.map(file => (
            <div className="file-card" key={file.key}>
              <span className="file-card-name">{file.label}</span>
              <span className="file-card-actions">
                <button type="button" className="btn ghost file-card-btn" onClick={() => onPreviewFile(file)}>Preview</button>
                {file.downloadUrl ? (
                  <a className="btn ghost file-card-btn" href={file.downloadUrl} download={file.label}>Download</a>
                ) : null}
              </span>
            </div>
          ))}
        </div>
      ) : null}
      {streamErr ? <div className="u-err" style={{marginTop: 6, fontSize: 12}}>{streamErr}</div> : null}
    </div>
  );
}
