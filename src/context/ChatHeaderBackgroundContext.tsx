import {createContext,useCallback,useContext,useMemo,useState,type ReactNode} from 'react';

const INITIAL_HEADER_BACKGROUND_HEIGHT=70;

type ChatHeaderBackgroundContextValue={height:number;reportHeight:(height:number)=>void};

const DEFAULT_VALUE:ChatHeaderBackgroundContextValue={
  height:INITIAL_HEADER_BACKGROUND_HEIGHT,
  reportHeight:()=>{},
};

const ChatHeaderBackgroundContext=createContext(DEFAULT_VALUE);

export function ChatHeaderBackgroundProvider({children}:{children:ReactNode}){
  const [height,setHeight]=useState(INITIAL_HEADER_BACKGROUND_HEIGHT);
  const reportHeight=useCallback((nextHeight:number)=>{
    if(!Number.isFinite(nextHeight)||nextHeight<=0)return;
    setHeight(current=>Math.abs(current-nextHeight)<0.5?current:nextHeight);
  },[]);
  const value=useMemo(()=>({height,reportHeight}),[height,reportHeight]);
  return <ChatHeaderBackgroundContext.Provider value={value}>{children}</ChatHeaderBackgroundContext.Provider>;
}

export function useChatHeaderBackground(){
  return useContext(ChatHeaderBackgroundContext);
}
