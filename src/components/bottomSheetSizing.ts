const BOTTOM_SHEET_MAX_HEIGHT_RATIO=0.65;
const BOTTOM_SHEET_HEADER_HEIGHT=104;
const BOTTOM_SHEET_OPTION_HEIGHT=52;

export function getAdaptiveBottomSheetHeight(screenHeight:number,optionCount:number,maxHeightRatio=BOTTOM_SHEET_MAX_HEIGHT_RATIO){
  const count=Math.max(0,Math.ceil(optionCount));
  return Math.min(screenHeight*maxHeightRatio,BOTTOM_SHEET_HEADER_HEIGHT+count*BOTTOM_SHEET_OPTION_HEIGHT);
}
