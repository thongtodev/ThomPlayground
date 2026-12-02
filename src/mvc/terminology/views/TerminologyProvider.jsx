import React,{createContext,useContext,useMemo} from 'react';
import {createTerminology,DEFAULT_TERMINOLOGY} from '../model/terminologyModel.js';
const Context=createContext(DEFAULT_TERMINOLOGY);
/** View adapter. Model is recalculated when Supabase Admin settings change. */
export function TerminologyProvider({overrides,children}) {
  const model=useMemo(()=>createTerminology(overrides),[overrides]);
  return <Context.Provider value={model}>{children}</Context.Provider>;
}
export function useTerminology(){return useContext(Context);}
