export interface UpdateInfo {
  version: string;
  current: string;
  notes: string;
  page: string;
  file: { name: string; url: string; size: number } | null;
}

interface Props {
  info: UpdateInfo;
  progress: number | null;
  onInstall: () => void;
  onLater: () => void;
  onSkip: () => void;
}

export function UpdateBanner({ info, progress, onInstall, onLater, onSkip }: Props) {
  const busy = progress !== null;
  return (
    <div className="update-banner" role="status">
      <div className="ub-head">
        <span className="ub-ikon">⬇</span>
        <b>ViddeModel {info.version} er klar</b>
        {!busy && <button className="ub-x" title="Senere" onClick={onLater}>✕</button>}
      </div>
      <div className="ub-sub">Du har versjon {info.current}.</div>
      {busy ? (
        <div className="ub-progress"><div style={{ width: `${Math.round((progress ?? 0) * 100)}%` }} /><span>Laster ned … {Math.round((progress ?? 0) * 100)} %</span></div>
      ) : (
        <div className="ub-actions">
          <button className="primary" onClick={onInstall}>⬇ Last ned og installer</button>
          <button className="ub-link" onClick={onSkip}>Hopp over denne</button>
        </div>
      )}
    </div>
  );
}
