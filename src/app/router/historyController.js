import {parseLocation} from './routeModel.js';

/** Minimal browser adapter: injected history/location makes navigation testable
 * without React, a DOM emulator, or access to the real window object. */
export function commitNavigation(browser,path,{replace=false}={}){
 const current=browser.location.pathname+browser.location.search+browser.location.hash;
 if(current!==path)browser.history[replace?'replaceState':'pushState']({},'',path);
 return parseLocation(browser.location);
}
