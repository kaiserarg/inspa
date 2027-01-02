import Avatar from "../components/Avatar.jsx";
import Page from "../components/Page.jsx";
import { PEOPLE } from "../data/people.js";

const DAYS = [
  [
    "Today",
    [
      ["jonas", "moved", "Single sign-on for larger teams", "to In progress", "10:42"],
      ["priya", "asked about", "Invoice page: filters and search", "“Can we save a filter?”", "10:15"],
      ["tomas", "sent", "Export invoices as CSV", "to review", "9:30"],
    ],
  ],
  [
    "Yesterday",
    [
      ["ada", "finished", "Launch announcement, first draft", "", "16:58"],
      ["maya", "added 3 steps to", "Price page for the spring plans", "", "14:20"],
      ["priya", "planned", "Interview five finance leads", "for 19 March", "11:05"],
    ],
  ],
];

export default function Activity() {
  return (
    <Page title="Activity">
      {DAYS.map(([day, events]) => (
        <section className="day" key={day}>
          <h2>{day}</h2>
          <ul className="rows">
            {events.map(([who, did, what, how, time]) => (
              <li className="event" key={time}>
                <Avatar who={who} size={36} />
                <span>
                  {PEOPLE[who].name} {did} <b>{what}</b> {how}
                </span>
                <time>{time}</time>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </Page>
  );
}
