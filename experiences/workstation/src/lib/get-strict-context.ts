import { createContext, useContext } from "react";

export function getStrictContext<T>(name: string) {
  const Context = createContext<T | undefined>(undefined);

  const useStrictContext = () => {
    const context = useContext(Context);
    if (!context) throw new Error(`${name} is missing a Context Provider`);
    return context;
  };

  return [Context.Provider, useStrictContext] as const;
}
