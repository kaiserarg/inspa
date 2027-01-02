import { LANES } from "../data/tasks.js";
import { useTasks } from "../data/useTasks.jsx";
import Avatar from "./Avatar.jsx";
import Icon from "./Icon.jsx";
import Label from "./Label.jsx";

export default function TaskCard({ task }) {
  const { move } = useTasks();
  const at = LANES.findIndex((lane) => lane.id === task.lane);
  const to = (lane, icon) =>
    lane && (
      <button type="button" aria-label={`Move ${task.id} to ${lane.name}`} onClick={() => move(task.id, lane.id)}>
        <Icon name={icon} size={14} />
      </button>
    );
  return (
    <article className="card" draggable onDragStart={(event) => event.dataTransfer.setData("text/plain", task.id)}>
      <div className="card-top">
        <Label>{task.label}</Label>
        <span className="card-move">
          {to(LANES[at - 1], "left")}
          {to(LANES[at + 1], "right")}
        </span>
      </div>
      <h3 className="card-title">{task.title}</h3>
      {task.steps && (
        <div className="progress" role="img" aria-label={`${task.done} of ${task.steps} steps done`}>
          <i style={{ width: `${(task.done / task.steps) * 100}%` }} />
        </div>
      )}
      <div className="card-foot">
        <span>{task.due}</span>
        {task.notes > 0 && (
          <span className="notes">
            <Icon name="note" size={14} /> {task.notes}
          </span>
        )}
        <Avatar who={task.who} />
      </div>
    </article>
  );
}
