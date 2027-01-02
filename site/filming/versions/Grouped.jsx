import Avatar from "../components/Avatar.jsx";
import Label from "../components/Label.jsx";
import Page from "../components/Page.jsx";
import { LANES } from "../data/tasks.js";
import { useTasks } from "../data/useTasks.jsx";
import "../versions.css";

export default function Grouped() {
  const { tasks } = useTasks();
  return (
    <Page title="Spring launch, as a list">
      {LANES.filter((lane) => lane.id !== "done").map((lane) => (
        <section className={`stage stage-${lane.id}`} key={lane.id}>
          <h2 className="stage-name">{lane.name}</h2>
          <ul className="stage-list">
            {tasks
              .filter((task) => task.lane === lane.id)
              .map((task) => (
                <li className="stage-task" key={task.id}>
                  <b>{task.title}</b>
                  <span>
                    <Label>{task.label}</Label>
                  </span>
                  <span>{task.due}</span>
                  <Avatar who={task.who} size={32} />
                </li>
              ))}
          </ul>
        </section>
      ))}
    </Page>
  );
}
