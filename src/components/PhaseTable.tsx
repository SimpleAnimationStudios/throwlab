import { PHASE_META, Phase, PhaseKey } from '../analysis/types';
import { ConfBadge } from './ui';

export function PhaseTable({ phases, current, onSelect }: { phases: Phase[]; current?: PhaseKey | null; onSelect: (p: Phase) => void }) {
  return (
    <table className="ptable">
      <thead>
        <tr><th>Phase</th><th className="r">Start</th><th className="r">Dur.</th><th className="r">End</th><th className="r">Conf.</th></tr>
      </thead>
      <tbody>
        {phases.map((p) => (
          <tr key={p.key} className={current === p.key ? 'cur' : ''} onClick={() => onSelect(p)} title={PHASE_META[p.key].desc}>
            <td><div className="pname"><i className="dot" style={{ background: PHASE_META[p.key].color }} />{PHASE_META[p.key].short}</div></td>
            <td className="r num">{Math.round(p.start)}</td>
            <td className="r num" style={{ color: 'var(--text)', fontWeight: 650 }}>{Math.round(p.duration)}</td>
            <td className="r num">{Math.round(p.end)}</td>
            <td className="r"><ConfBadge c={p.confidence} /></td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr><td colSpan={5} className="faint" style={{ paddingTop: 10, fontSize: 11 }}>All times in milliseconds from clip start. Release is an instant, shown as a 1-frame window.</td></tr>
      </tfoot>
    </table>
  );
}
