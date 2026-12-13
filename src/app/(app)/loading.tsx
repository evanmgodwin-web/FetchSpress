// Shown at once while the next screen is being built (decision 90), so a click always gets an immediate response.
export default function Loading() {
  return (
    <div role="status" aria-live="polite" aria-busy="true" aria-label="Loading">
      <div className="pagehead">
        <div>
          <div className="skel" style={{ width: 180, height: 28 }} />
          <div className="skel" style={{ width: 260, height: 14, marginTop: 10 }} />
        </div>
        <div className="skel" style={{ width: 220, height: 38, borderRadius: 10 }} />
      </div>
      <div className="skelcard">
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} className="skelrow">
            <div className="skel" style={{ width: 38, height: 38, borderRadius: 9, flex: "none" }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="skel" style={{ width: `${55 - (i % 3) * 9}%`, height: 14 }} />
              <div className="skel" style={{ width: `${30 + (i % 4) * 5}%`, height: 11, marginTop: 8 }} />
            </div>
            <div className="skel hide-m" style={{ width: 90, height: 14 }} />
          </div>
        ))}
      </div>
      <span className="sr">Loading…</span>
    </div>
  );
}
