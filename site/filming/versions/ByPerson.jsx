import Avatar from "../components/Avatar.jsx";
import Label from "../components/Label.jsx";
import Page from "../components/Page.jsx";
import { PEOPLE } from "../data/people.js";
import { LANES } from "../data/tasks.js";
import { useTasks } from "../data/useTasks.jsx";
import "../versions.css";

export default function ByPerson() {
  const { tasks } = useTasks();
  return (
    <Page title="Who does what">
      <div className="grid-people">
        <span />
        {LANES.map((lane) => (
          <h2 className="grid-lane" key={lane.id}>
            {lane.name}
          </h2>
        ))}
        {Object.entries(PEOPLE).map(([id, { name }]) => (
          <div className="person-row" key={id}>
            <div className="person-name">
              <Avatar who={id} size={44} />
              <b>{name}</b>
            </div>
            {LANES.map((lane) => (
              <div className={`cell cell-${lane.id}`} key={lane.id}>
                {tasks
                  .filter((task) => task.who === id && task.lane === lane.id)
                  .map((task) => (
                    <div className="mini" key={task.id}>
                      <Label>{task.label}</Label>
                      <b>{task.title}</b>
                    </div>
                  ))}
              </div>
            ))}
          </div>
        ))}
      </div>
    </Page>
  );
}
