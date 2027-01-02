import Label from "../components/Label.jsx";
import Page from "../components/Page.jsx";
import { ME } from "../data/people.js";
import { LANES } from "../data/tasks.js";
import { useTasks } from "../data/useTasks.jsx";

export default function MyTasks() {
  const { tasks, move, loading, error } = useTasks();
  const mine = tasks.filter((task) => task.who === ME);
  if (loading) return <Page title="My tasks">Loading your tasks…</Page>;
  if (error) return <Page title="My tasks">Couldn't load your tasks.</Page>;
  return (
    <Page title="My tasks">
      {mine.length === 0 && <p>Nothing is assigned to you.</p>}
      <ul className="rows">
        {mine.map((task) => (
          <li className="row" key={task.id}>
            <input
              type="checkbox"
              aria-label={`${task.title} is done`}
              checked={task.lane === "done"}
              onChange={(event) => move(task.id, event.target.checked ? "done" : "doing")}
            />
            <b>{task.title}</b>
            <Label>{task.label}</Label>
            <span className={`lane-name lane-name-${task.lane}`}>{LANES.find((lane) => lane.id === task.lane).name}</span>
            <span className="due">{task.due}</span>
          </li>
        ))}
      </ul>
    </Page>
  );
}
