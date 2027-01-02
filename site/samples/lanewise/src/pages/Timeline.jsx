import Avatar from "../components/Avatar.jsx";
import Page from "../components/Page.jsx";
import { useTasks } from "../data/useTasks.jsx";

const WEEKS = ["2 March", "9 March", "16 March", "23 March"];
const DAYS = 20;

export default function Timeline() {
  const { tasks } = useTasks();
  const planned = [...tasks].sort((a, b) => a.start - b.start);
  return (
    <Page title="Timeline">
      <div className="timeline">
        <div className="weeks">
          {WEEKS.map((week) => (
            <span key={week}>{week}</span>
          ))}
        </div>
        {planned.map((task) => (
          <div className="track" key={task.id}>
            <div
              className={`bar bar-${task.label.toLowerCase()}`}
              style={{ marginLeft: `${(task.start / DAYS) * 100}%`, minWidth: `${(Math.min(task.days, DAYS - task.start) / DAYS) * 100}%` }}
            >
              <Avatar who={task.who} size={24} />
              {task.title}
            </div>
          </div>
        ))}
      </div>
    </Page>
  );
}
