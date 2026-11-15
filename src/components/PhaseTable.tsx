import { Fragment } from 'react';
import { LANES, MOMENT_META, Moment, PHASE_META, PHASE_ORDER, Phase, PhaseKey } from '../analysis/types';
import { InfoButton } from './Glossary';
import { ConfBadge } from './ui';

const ms = (v: number) => Math.round(v);

/**
 * Phases grouped by lane: start / duration / end in ms from clip start, plus confidence.
 * Upper 90 is a moment and shows a time only. Phases that were not detected are listed as such.
 */
export function PhaseTable({ phases, moments, current, onSelect }: {
  phases: Phase[]; moments: Moment[]; current?: PhaseKey[]; onSelect: (t: number) => void;
}) {
  const u90 = moments.find((m) => m.key === 'upper90');
  return (
    <table className="ptable">
      <thead>
        <tr><th>Phase</th><th className="r">Start</th><th className="r">Dur.</th><th className="r">End</th><th className="r">Conf.</th></tr>
      </thead>
      <tbody>
        {LANES.map((ln) => (
          <Fragment key={ln.key}>
            <tr className="lane-h"><td colSpan={5}>{ln.label}</td></tr>
            {PHASE_ORDER.filter((k) => PHASE_META[k].lane === ln.key).map((k) => {
              const p = phases.find((x) => x.key === k);
              const meta = PHASE_META[k];
              const row = (
                <tr key={k} className={`${p ? '' : 'missing'} ${p?.approx ? 'approx' : ''} ${p && current?.includes(k) ? 'cur' : ''}`}
                  onClick={() => p && onSelect(p.start)} title={p?.note ?? meta.desc}>
                  <td><div className="pname"><i className="dot" style={{ background: meta.color }} />{meta.label}<InfoButton term={k} />{p?.manual ? <span className="approx-tag manual">manual</span> : p?.approx && <span className="approx-tag">approx.</span>}</div></td>
                  {p ? (
                    <>
                      <td className="r num">{ms(p.start)}</td>
                      <td className="r num" style={{ color: 'var(--text)', fontWeight: 650 }}>{ms(p.duration)}</td>
                      <td className="r num">{ms(p.end)}</td>
                      <td className="r"><ConfBadge c={p.confidence} /></td>
                    </>
                  ) : <td colSpan={4} className="r">not detected</td>}
                </tr>
              );
              if (ln.key !== 'arm' || k !== 'backstroke') return row;
              // Upper 90 sits between Backstroke and Elbow Path.
              return (
                <Fragment key={k}>
                  {row}
                  <tr className={`${u90 ? '' : 'missing'} ${u90?.approx ? 'approx' : ''}`} onClick={() => u90 && onSelect(u90.t)}
                    title={u90 ? `2-D elbow ≈${u90.elbowAngleDeg != null ? Math.round(u90.elbowAngleDeg) : '?'}° (approx.)` : MOMENT_META.upper90.desc}>
                    <td><div className="pname"><i className="diamond" style={{ background: MOMENT_META.upper90.color }} />Upper 90 Position<InfoButton term="upper90" />{u90?.manual ? <span className="approx-tag manual">manual</span> : u90?.approx && <span className="approx-tag">approx.</span>}</div></td>
                    {u90 ? (
                      <>
                        <td className="r num">{ms(u90.t)}</td>
                        <td className="r faint" title="A moment — no duration">—</td>
                        <td className="r faint">—</td>
                        <td className="r"><ConfBadge c={u90.confidence} /></td>
                      </>
                    ) : <td colSpan={4} className="r">not detected</td>}
                  </tr>
                </Fragment>
              );
            })}
          </Fragment>
        ))}
      </tbody>
      <tfoot>
        <tr><td colSpan={5} className="faint" style={{ paddingTop: 10, fontSize: 11 }}>
          Times in ms from clip start. Phases in different lanes overlap. Upper 90 is a moment (time only); Release, Front-Foot Plant and Max Layback are marker lines.
        </td></tr>
      </tfoot>
    </table>
  );
}
