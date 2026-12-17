import { useEffect, useRef, useState } from 'react';

export default function CopyCode({ code }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      // Fallback for insecure contexts / older browsers.
      const el = document.createElement('textarea');
      el.value = code; el.setAttribute('readonly', ''); el.style.position = 'fixed'; el.style.opacity = '0';
      document.body.appendChild(el); el.select();
      try { document.execCommand('copy'); } catch { /* ignore */ }
      document.body.removeChild(el);
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 1800);
  }
  return <button type="button" className={`copy-btn ${copied ? 'copied' : ''}`} onClick={copy} aria-label={copied ? 'Invite code copied' : `Copy invite code ${code}`} title="Copy invite code">
    <span className="copy-icon" aria-hidden="true">
      <svg className="i-copy" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="12" height="12" rx="2.5" /><path d="M5 15V6.5A2.5 2.5 0 0 1 7.5 4H15" /></svg>
      <svg className="i-check" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
    </span>
    <span className="copy-label" aria-live="polite">{copied ? 'Copied' : 'Copy'}</span>
  </button>;
}
