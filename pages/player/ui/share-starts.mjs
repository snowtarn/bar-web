// Where a shared link may start: the moment shown, or a little before it so that the moment is
// not missed while the page loads.

const LEADS = [0, 5, 10]; // seconds

// [{frame, lead}], without those before the replay's start.
export function shareStarts({ first, perSecond }, frame) {
  return LEADS.map((lead) => ({ lead, frame: frame - lead * perSecond })).filter(
    (start) => start.lead === 0 || start.frame >= first,
  );
}

export const leadText = (lead) => (lead === 0 ? "now" : `${lead} s earlier`);
