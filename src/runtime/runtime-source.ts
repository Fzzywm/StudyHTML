import handwritingCoreSource from './handwriting-core.js?raw';
import readerRuntimeSource from './reader-runtime.js?raw';

const sharedSource = handwritingCoreSource.replace(
  /\n\/\/ STUDYHTML_RUNTIME_EXPORT_START[\s\S]*?\/\/ STUDYHTML_RUNTIME_EXPORT_END\s*$/,
  '',
);

export const runtimeSource = `${sharedSource}\n${readerRuntimeSource}`;
