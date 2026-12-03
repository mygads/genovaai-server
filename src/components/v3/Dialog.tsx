'use client';
import {useEffect,useRef,type ReactNode} from 'react';
export default function Dialog({label,alert=false,onClose,children}:{label:string;alert?:boolean;onClose:()=>void;children:ReactNode}){
 const ref=useRef<HTMLElement>(null),close=useRef(onClose);
 useEffect(()=>{close.current=onClose;},[onClose]);
 useEffect(()=>{
  const old=document.activeElement as HTMLElement|null,root=ref.current;
  if(!root)return;
  const focusables=()=>Array.from(root.querySelectorAll<HTMLElement>('button:not([disabled]),a[href],input:not([disabled]),textarea:not([disabled]),select:not([disabled]),[tabindex="0"]')).filter(el=>el.getClientRects().length>0);
  (focusables()[0]||root).focus();
  function key(e:KeyboardEvent){
   if(e.key==='Escape'){e.preventDefault();close.current();return;}
   if(e.key!=='Tab')return;const elements=focusables();if(!elements.length){e.preventDefault();root?.focus();return;}
   const first=elements[0],last=elements.at(-1)!;
   if(e.shiftKey&&(document.activeElement===first||!root?.contains(document.activeElement))){e.preventDefault();last.focus();}
   else if(!e.shiftKey&&(document.activeElement===last||!root?.contains(document.activeElement))){e.preventDefault();first.focus();}
  }
  document.addEventListener('keydown',key);const previous=document.body.style.overflow;document.body.style.overflow='hidden';
  return()=>{document.removeEventListener('keydown',key);document.body.style.overflow=previous;if(old?.isConnected)old.focus();};
 },[]);
 return <div className="gv-overlay"><section ref={ref} role={alert?'alertdialog':'dialog'} aria-modal="true" aria-label={label} tabIndex={-1} className="gv-dialog">{children}</section></div>;
}
