// LJ-SPATIAL-PERIODS: the eight ordinary periods belong to the Gregorian preset.
import {gregorianPreset} from './gregorian-preset.js';
export {usesDefaultGregorianPeriods} from './gregorian-preset.js';
export const gregorianPeriods = gregorianPreset.periods.map(({id,name,startHour})=>[id,name,startHour]);
export const TIME_BAND_LABELS = Object.fromEntries(gregorianPeriods.map(([id,name])=>[id,name+'权重']));

// Preserve the former profiles at the clock's representative hours (06, 09:30, 12, 15, 18, 20, 23, 02).
// Positive weights promote a place. They never change quotas or hide a category.
const gregorianDefaults = {
  //                     清晨 上午 正午 下午 傍晚 夜晚 深夜 凌晨
  always_24h:              [ 2,   0,   0,   0,   0,   0,   2,   2],
  gentle_neighborhood:     [ 0,   1,   1,   1,   1,   1,   0,  -1],
  morning_market:          [ 2,   2,   2,   0,  -6,  -6,  -6,  -6],
  early_cafe_bakery:       [ 0,   2,   2,   2,   2,   0,  -6,  -6],
  civic_early_close:       [-4,   2,   2,   2,   0,  -4,  -6,  -6],
  shrine_park_daylight:    [ 0,   2,   2,   2,   2,  -1,  -6,  -6],
  office_clinic_workday:   [-4,   2,   2,   2,   2,  -1,  -6,  -6],
  local_shotengai_fresh:   [-6,   2,   2,   2,   2,   0,  -6,  -6],
  boutique_specialty_day:  [-6,  -1,   2,   2,   2,   2,  -4,  -6],
  arcade_mall_commercial:  [-6,   0,   2,   2,   2,   2,  -4,  -6],
  dining_super_evening:    [-6,  -1,   2,   2,   2,   2,   0,  -6],
  hankagai_late_dining:    [-6,  -4,   2,   2,   2,   2,   2,   0],
  izakaya_evening_night:   [-6,  -6,  -6,  -4,   2,   3,   3,  -1],
  deep_nightlife:          [-1,  -6,  -6,  -4,   2,   3,   3,   3],
};
export const TIME_SCHEDULES = Object.fromEntries(Object.entries(gregorianDefaults).map(([key,values])=>
  [key,{key,weights:Object.fromEntries(gregorianPeriods.map(([period],i)=>[period,values[i]]))}]));
