import { Link } from "react-router-dom";
import { money, STAGES } from "../data.js";
import { useDeals } from "../useDeals.jsx";

export default function DealCard({ deal }) {
  const { move } = useDeals();
  const next = STAGES[STAGES.indexOf(deal.stage) + 1];
  return (
    <article className="deal" draggable onDragStart={(event) => event.dataTransfer.setData("text/plain", String(deal.id))}>
      <h3 className="deal-name">
        <Link to="/company">{deal.company}</Link>
      </h3>
      <p>{deal.what}</p>
      <strong className="deal-value">{money(deal.value)}</strong>
      <div className="deal-foot">
        <span>{deal.next}</span>
        {next && (
          <button type="button" aria-label={`Move ${deal.company} to ${next}`} onClick={() => move(deal.id, next)}>
            →
          </button>
        )}
      </div>
    </article>
  );
}
