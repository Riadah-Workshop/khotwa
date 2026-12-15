'use client';
// Tiny hooks shared by the dashboard; large message/visitor panels stay lazy.
import {useEffect,useState} from 'react';
import {canBackgroundRefresh} from '../lib/refresh-activity';
import {readApiResponse} from '../lib/client-api';

export function useMessageCount(){const [count,setCount]=useState(0);useEffect(()=>{let live=true;const load=async()=>{try{const r=await fetch('/api/messages?count=1',{cache:'no-store'});if(r.ok){const v:any=await readApiResponse(r);if(live)setCount(v.counts?.new||0);}}catch{}};load();const t=setInterval(()=>{if(canBackgroundRefresh())load();},30000);return()=>{live=false;clearInterval(t);};},[]);return count;}

export function useVisitorCount(){const [count,setCount]=useState(0);useEffect(()=>{let live=true;async function load(){try{const r=await fetch('/api/visits?count=1',{cache:'no-store'});if(r.ok){const v:any=await readApiResponse(r);if(live)setCount(v.waiting||0);}}catch{}}load();const t=setInterval(()=>{if(canBackgroundRefresh())load();},15000);return()=>{live=false;clearInterval(t);};},[]);return count;}

/** Leave requests from parents that wait for an answer (the number on the Student Affairs menu). The leave screen can update it after an answer. */
export function useLeaveCount(){const [count,setCount]=useState(0);useEffect(()=>{let live=true;async function load(){try{const r=await fetch('/api/leave?count=1',{cache:'no-store'});if(r.ok){const v:{pending?:unknown}=await readApiResponse(r);if(live&&typeof v.pending==='number')setCount(v.pending);}}catch{}}load();const t=setInterval(()=>{if(canBackgroundRefresh())load();},60000);return()=>{live=false;clearInterval(t);};},[]);return [count,setCount] as const;}
/** Notes parents wrote about their children that nobody on Student Affairs has opened yet, new or changed (the number on the menu). The notes screen can update it after reading them. */
export function useFamilyNoteCount(){const [count,setCount]=useState(0);useEffect(()=>{let live=true;async function load(){try{const r=await fetch('/api/child-info?count=1',{cache:'no-store'});if(r.ok){const v:{unseen?:unknown}=await readApiResponse(r);if(live&&typeof v.unseen==='number')setCount(v.unseen);}}catch{}}load();const t=setInterval(()=>{if(canBackgroundRefresh())load();},60000);return()=>{live=false;clearInterval(t);};},[]);return [count,setCount] as const;}
/** Absence notices for today that nobody on Student Affairs has opened yet (the number on the menu). The notices screen can update it after reading them. */
export function useAbsenceNoticeCount(){const [count,setCount]=useState(0);useEffect(()=>{let live=true;async function load(){try{const r=await fetch('/api/absence-notices?count=1',{cache:'no-store'});if(r.ok){const v:{unseen?:unknown}=await readApiResponse(r);if(live&&typeof v.unseen==='number')setCount(v.unseen);}}catch{}}load();const t=setInterval(()=>{if(canBackgroundRefresh())load();},60000);return()=>{live=false;clearInterval(t);};},[]);return [count,setCount] as const;}
