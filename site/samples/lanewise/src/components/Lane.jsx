import { useState } from "react";
import { useTasks } from "../data/useTasks.jsx";
import Icon from "./Icon.jsx";
import TaskCard from "./TaskCard.jsx";

export default function Lane({ lane, tasks }) {
  const { move, add } = useTasks();
  const [over, setOver] = useState(false);
  const [writing, setWriting] = useState(false);
  const save = (event) => {
    event.preventDefault();
    const title = new FormData(event.currentTarget).get("title").trim();
    if (title) add(title, lane.id);
    setWriting(false);
  };
  return (
    <section
      className={`lane lane-${lane.id}${over ? " lane-over" : ""}`}
      aria-label={lane.name}
      onDragOver={(event) => {
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setOver(false);
        move(event.dataTransfer.getData("text/plain"), lane.id);
      }}
    >
      <header className="lane-head">
        <h2>{lane.name}</h2>
        <span className="count">{tasks.length}</span>
        <button type="button" aria-label={`Add a task to ${lane.name}`} onClick={() => setWriting(true)}>
          <Icon name="plus" size={16} />
        </button>
      </header>
      {writing && (
        <form className="card" onSubmit={save}>
          <input
            name="title"
            aria-label="What needs doing?"
            placeholder="What needs doing?"
            autoFocus
            onBlur={(event) => event.currentTarget.form.requestSubmit()}
          />
        </form>
      )}
      {tasks.map((task) => (
        <TaskCard key={task.id} task={task} />
      ))}
    </section>
  );
}
