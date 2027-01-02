export default function Label({ children }) {
  return <span className={`label label-${children.toLowerCase()}`}>{children}</span>;
}
