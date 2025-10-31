import React from "react";
import Router from "./router";
import { notification } from "antd";

notification.config({
  placement: 'topRight',
  top: 24,
  duration: 3,
})


const App: React.FC = () => {
  return <Router />;
};

export default App;
