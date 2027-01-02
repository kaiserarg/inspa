import Avatar from "../../../src/components/Avatar.jsx";
import { PEOPLE } from "../../../src/data/people.js";
import "./share.css";

const CAN = { maya: "Owner", jonas: "Can edit", priya: "Can edit" };

export default function ShareBoard() {
  return (
    <div className="share-over">
      <section className="share-window" role="dialog" aria-label="Share Spring launch">
        <h1>Share Spring launch</h1>
        <div className="share-invite">
          <input aria-label="Email" defaultValue="sam@northwind.example" />
          <button type="button" className="button">
            Invite
          </button>
        </div>
        <ul>
          {Object.entries(CAN).map(([id, can]) => (
            <li key={id}>
              <Avatar who={id} size={40} />
              <b>{PEOPLE[id].name}</b>
              <span>{can}</span>
            </li>
          ))}
        </ul>
        <p>
          <b>Anyone with the link</b>
          <span>Can look</span>
        </p>
      </section>
    </div>
  );
}
