import { createContext, useContext, type JSX } from 'solid-js';
import { createMemo } from 'solid-js';
import { generateCity } from '../lib/cityGen';
import { buildSourceData, type SourceData } from '../lib/geoJson';
import type { CityModel } from '../lib/types';

interface CityContextValue {
  model: CityModel;
  sources: SourceData;
}

const CityContext = createContext<CityContextValue>();

export function CityProvider(props: { children: JSX.Element }) {
  const value = createMemo<CityContextValue>(() => {
    const model = generateCity();
    const sources = buildSourceData(model);
    return { model, sources };
  })();
  return <CityContext.Provider value={value}>{props.children}</CityContext.Provider>;
}

export function useCity(): CityContextValue {
  const ctx = useContext(CityContext);
  if (!ctx) throw new Error('useCity 必须在 CityProvider 内使用');
  return ctx;
}
