export default function Ticket({ ticket, open, onOpen }) {
  return (
    <button type="button" className={open ? "ticket ticket-open" : "ticket"} aria-pressed={open} onClick={onOpen}>
      <span className="ticket-from">
        {ticket.from}
        <time>{ticket.when}</time>
      </span>
      <b className="ticket-subject">{ticket.subject}</b>
      <span className={`state state-${ticket.state.toLowerCase()}`}>{ticket.state}</span>
    </button>
  );
}
