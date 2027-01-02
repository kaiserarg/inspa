import DealCard from "../components/DealCard.jsx";
import Nav from "../components/Nav.jsx";
import { money, STAGES } from "../data.js";
import { useDeals } from "../useDeals.jsx";

const sum = (deals) => deals.reduce((total, deal) => total + deal.value, 0);

export default function Pipeline() {
  const { deals, move } = useDeals();
  return (
    <div className="page">
      <Nav />
      <div className="title-row">
        <h1 className="title">Pipeline</h1>
        <p className="open">
          <b>{money(sum(deals.filter((deal) => deal.stage !== "Won")))}</b> still open
        </p>
      </div>
      <div className="stages">
        {STAGES.map((stage) => {
          const here = deals.filter((deal) => deal.stage === stage);
          return (
            <section
              className={stage === "Won" ? "stage stage-won" : "stage"}
              key={stage}
              aria-label={stage}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                event.preventDefault();
                move(Number(event.dataTransfer.getData("text/plain")), stage);
              }}
            >
              <header className="stage-head">
                <h2>{stage}</h2>
                <span>{money(sum(here))}</span>
              </header>
              {here.map((deal) => (
                <DealCard key={deal.id} deal={deal} />
              ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}
