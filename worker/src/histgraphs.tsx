// The online match's own graphs and tables, drawn from a saved game. Loaded only when such a game is opened.
import { GraphPanel } from './graphs'
import { PerfHex, PerfTable, PeriodTable, SubjectTable } from './team'
import type { Snapshot } from './snapshots'
import './online.css'

export default function HistoryGraphs({ snap }: { snap: Snapshot }) {
  const { S, log, NM, me } = snap,
    np = S.np || 2
  return (
    <div className="recap histrecap">
      <GraphPanel S={S} log={log} NM={NM} hex={<PerfHex S={S} log={log} NM={NM} />} />
      <PerfTable S={S} log={log} NM={NM} me={me} />
      <div className="two">
        <div>
          <PeriodTable S={S} NM={NM} np={np} />
        </div>
        <div>
          <SubjectTable log={log} NM={NM} />
        </div>
      </div>
    </div>
  )
}
