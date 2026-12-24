const FREIGHT_NOTE = "Freight is not recorded yet, so this total is too low";
/** The small box beside a total when freight is missing (decision 228). Reserves its space only inside `.amt`, so amounts stay aligned. Use it wherever a total can be too low for this reason (decision 260). */
export function FreightIcon() {
  return (
    <span className="frt" data-tip={FREIGHT_NOTE} role="img" aria-label={FREIGHT_NOTE} tabIndex={0}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 8l8.5-4 8.5 4v9l-8.5 4-8.5-4z" /><path d="M3.5 8l8.5 4 8.5-4M12 12v9" /></svg></span>
  );
}
