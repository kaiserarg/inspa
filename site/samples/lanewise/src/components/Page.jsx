import Sidebar from "./Sidebar.jsx";

export default function Page({ title, side, children }) {
  return (
    <div className="page">
      <Sidebar />
      <main className="main">
        <header className="top">
          <h1 className="title">{title}</h1>
          {side}
        </header>
        {children}
      </main>
    </div>
  );
}
