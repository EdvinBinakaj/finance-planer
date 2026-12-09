import { data } from "react-router";

export function loader() {
  throw data("errors.notFoundText", { status: 404 });
}

export default function NotFound() {
  return null;
}
