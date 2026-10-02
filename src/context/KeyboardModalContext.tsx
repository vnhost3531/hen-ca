import {createContext,useCallback,useContext,useEffect,useMemo,useRef,useState,type PropsWithChildren} from 'react';

type ModalKeyboardContextValue={active:boolean;register:(token:object,active:boolean)=>void};
const ModalKeyboardContext=createContext<ModalKeyboardContextValue>({active:false,register:()=>{}});

export function KeyboardModalProvider({children}:PropsWithChildren){
  const [activeTokens,setActiveTokens]=useState<Set<object>>(()=>new Set());
  const register=useCallback((token:object,active:boolean)=>setActiveTokens(current=>{
    if(current.has(token)===active)return current;
    const next=new Set(current);
    if(active)next.add(token);else next.delete(token);
    return next;
  }),[]);
  const value=useMemo(()=>({active:activeTokens.size>0,register}),[activeTokens,register]);
  return <ModalKeyboardContext.Provider value={value}>{children}</ModalKeyboardContext.Provider>;
}

export function useKeyboardModalActive(){return useContext(ModalKeyboardContext).active;}
export function useKeyboardModalRegistration(token:object,active:boolean){
  const register=useContext(ModalKeyboardContext).register;
  useEffect(()=>{
    if(!active)return;
    register(token,true);
    return()=>register(token,false);
  },[active,register,token]);
}

export function useKeyboardModalToken(){return useRef({}).current;}
