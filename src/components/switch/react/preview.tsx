import { useState } from "react";
import { m } from "@/paraglide/messages";
import { switchExamples } from "../index.preview";
import { Switch } from "./.";

export const Preview = () => {
  const [animated, setAnimated] = useState(true);
  return (
    <div className="grid gap-4">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={animated}
          onChange={(event) => setAnimated(event.target.checked)}
        />
        {m.switch_animate()}
      </label>
      {switchExamples().map(({ key, props, label }) => (
        <label key={key} className="flex items-center gap-3">
          <Switch {...props} animated={animated} />
          <span>{label}</span>
        </label>
      ))}
    </div>
  );
};
