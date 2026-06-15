import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import BellInspection from "@/pages/BellInspection";

export default function App() {
  return (
    <Router>
      <Routes>
        <Route path="/" element={<BellInspection />} />
      </Routes>
    </Router>
  );
}
