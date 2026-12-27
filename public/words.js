// The words of a notification. The page and the server use the same ones.
export const needs = (a) => a.group === 'waiting' || a.group === 'trouble';
export const headline = (a) => (a.group === 'done' ? `${a.label} is finished` : a.group === 'trouble' ? `${a.label}: ${a.why}` : `${a.label} needs you`);
export const detail = (a) => (a.menu?.command ? `wants to run ${a.menu.command}` : a.menu?.title || a.title);
