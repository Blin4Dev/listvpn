// Конкурс с билетами есть только у проектов с feature contest_tickets (FGN: projects/fgn/app/pages/Contest.tsx).
// У остальных по этому адресу — главная.
import { Navigate } from "react-router-dom";

export default function Contest() {
  return <Navigate to="/" replace />;
}
