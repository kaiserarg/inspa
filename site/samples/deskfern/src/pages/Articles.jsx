import Rail from "../components/Rail.jsx";

const GROUPS = [
  ["Getting started", ["Make a workspace", "Invite your team", "Bring your data along"]],
  ["Billing", ["Change your plan", "Get a refund", "Add a purchase order"]],
  ["Reports", ["Share a report", "Export as CSV", "Compare two months"]],
  ["Accounts", ["Change the owner", "Turn on single sign-on", "Delete an account"]],
];

export default function Articles() {
  return (
    <div className="page">
      <Rail />
      <main className="main">
        <div className="title-row">
          <h1 className="title">Help articles</h1>
          <button type="button" className="button">
            Write an article
          </button>
        </div>
        <div className="articles">
          {GROUPS.map(([group, titles]) => (
            <section key={group}>
              <h2>{group}</h2>
              <ul>
                {titles.map((title) => (
                  <li key={title}>{title}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </main>
    </div>
  );
}
