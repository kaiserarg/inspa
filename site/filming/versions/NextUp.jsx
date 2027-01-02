import Avatar from "../components/Avatar.jsx";
import Page from "../components/Page.jsx";
import Sidebar from "../components/Sidebar.jsx";
import { PEOPLE } from "../data/people.js";
import { useTasks } from "../data/useTasks.jsx";
import "../versions.css";

export default function NextUp() {
  const { tasks } = useTasks();
  const [first, ...rest] = tasks.filter((task) => task.lane === "doing");
  const waiting = tasks.filter((task) => task.lane === "review");
  if (!first) return <Page title="Next up">Nothing is in progress.</Page>;
  return (
    <div className="page page-next">
      <Sidebar />
      <main className="main next-up">
        <section className="next-first">
          <span>Next to finish, {first.due}</span>
          <h1>{first.title}</h1>
          <p>
            <Avatar who={first.who} size={44} /> {PEOPLE[first.who].name}, {first.steps - first.done} steps to go
          </p>
        </section>
        {[...rest, ...waiting].map((task) => (
          <section className="next-card" key={task.id}>
            <span>{task.due}</span>
            <h2>{task.title}</h2>
            <Avatar who={task.who} size={36} />
          </section>
        ))}
      </main>
    </div>
  );
}
