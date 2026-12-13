import { useEffect } from "react";
import { useLocation, type Route } from "./state/route.js";
import { ToastHost } from "./ui/kit.js";
import BrandScreen from "./screens/Brand.js";
import CheckScreen from "./screens/Check.js";
import GenerateScreen from "./screens/Generate.js";
import ModelsScreen from "./screens/Models.js";

const TITLES: Record<Route, string> = {
  brand: "lookforge · Brand profile",
  generate: "lookforge · Generate",
  check: "lookforge · Check",
  models: "lookforge · Models",
};

export default function App() {
  const { route, anchor } = useLocation();

  useEffect(() => {
    document.title = TITLES[route];
    if (!anchor) window.scrollTo(0, 0);
  }, [route, anchor]);

  return (
    <>
      {route === "brand" ? <BrandScreen /> : null}
      {route === "generate" ? <GenerateScreen /> : null}
      {route === "check" ? <CheckScreen /> : null}
      {route === "models" ? <ModelsScreen /> : null}
      <ToastHost />
    </>
  );
}
