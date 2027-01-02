import Avatar from "../components/Avatar.jsx";
import Page from "../components/Page.jsx";
import { PEOPLE } from "../data/people.js";
import { LANES } from "../data/tasks.js";
import { useTasks } from "../data/useTasks.jsx";

export default function Team() {
  const { tasks } = useTasks();
  return (
    <Page
      title="Team"
      side={
        <button type="button" className="button">
          Invite someone
        </button>
      }
    >
      <div className="team">
        {Object.entries(PEOPLE).map(([id, person]) => {
          const theirs = tasks.filter((task) => task.who === id);
          return (
            <section className="person" key={id}>
              <Avatar who={id} size={64} />
              <h2>{person.name}</h2>
              <p>{person.role}</p>
              <div className="load">
                {LANES.map((lane) => (
                  <span key={lane.id}>
                    <b>{theirs.filter((task) => task.lane === lane.id).length}</b>
                    {lane.name}
                  </span>
                ))}
              </div>
            </section>
          );
        })}
      </div>
    </Page>
  );
}
