import { createRoot } from "react-dom/client";
import "./styles.css";
import App from "./App.jsx";
createRoot(document.getElementById("root")).render(<App />);
const bg = document.querySelector(".bg");
let raf = 0;
addEventListener("pointermove", (e) => {
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    bg.style.setProperty("--cx", e.clientX + "px");
    bg.style.setProperty("--cy", e.clientY + "px");
  });
});