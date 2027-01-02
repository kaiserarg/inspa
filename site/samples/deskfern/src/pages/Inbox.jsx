import { useState } from "react";
import Rail from "../components/Rail.jsx";
import Ticket from "../components/Ticket.jsx";
import { TICKETS } from "../data.js";

export default function Inbox() {
  const [tickets, setTickets] = useState(TICKETS);
  const [id, setId] = useState(TICKETS[0].id);
  const [words, setWords] = useState("");
  const ticket = tickets.find((t) => t.id === id);
  const send = (event) => {
    event.preventDefault();
    if (!words.trim()) return;
    const answer = ["Sam Okoro", "Now", words.trim()];
    setTickets((now) => now.map((t) => (t.id === id ? { ...t, state: "Waiting", messages: [...t.messages, answer] } : t)));
    setWords("");
  };
  return (
    <div className="page page-inbox">
      <Rail />
      <section className="list">
        <h1 className="title">Inbox</h1>
        {tickets.map((t) => (
          <Ticket key={t.id} ticket={t} open={t.id === id} onOpen={() => setId(t.id)} />
        ))}
      </section>
      <main className="talk">
        <header className="talk-head">
          <h2 className="subject">{ticket.subject}</h2>
          <p>
            {ticket.from}, {ticket.company}
          </p>
        </header>
        <div className="messages">
          {ticket.messages.map(([who, when, text]) => (
            <div className={who === ticket.from ? "message" : "message message-ours"} key={when + text}>
              <p>{text}</p>
              <span>
                {who}, {when}
              </span>
            </div>
          ))}
        </div>
        <form className="answer" onSubmit={send}>
          <textarea
            aria-label="Your answer"
            placeholder={`Answer ${ticket.from.split(" ")[0]}`}
            value={words}
            onChange={(event) => setWords(event.target.value)}
          />
          <button type="submit" className="button">
            Send
          </button>
        </form>
      </main>
    </div>
  );
}
