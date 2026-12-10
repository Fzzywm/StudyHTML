declare const __STUDYHTML_BUILD_ID__: string | undefined;

export const BUILD_ID = typeof __STUDYHTML_BUILD_ID__ === 'string' && __STUDYHTML_BUILD_ID__
  ? __STUDYHTML_BUILD_ID__
  : 'dev';
