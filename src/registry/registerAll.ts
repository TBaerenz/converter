import { converterRegistry } from './ConverterRegistry';
import { imageConverterModules } from '../engines/imageConverter';
import { pdfConverterModules } from '../engines/pdfConverter';
import { officeConverterModules } from '../engines/officeConverter';
import { dataConverterModules } from '../engines/dataConverter';
import { mediaConverterModules } from '../engines/mediaConverter';
import { fontConverterModules } from '../engines/fontConverter';

let registered = false;

export function registerAllConverters(): void {
  if (registered) return;
  registered = true;

  for (const mod of [
    ...imageConverterModules,
    ...pdfConverterModules,
    ...officeConverterModules,
    ...dataConverterModules,
    ...mediaConverterModules,
    ...fontConverterModules,
  ]) {
    converterRegistry.register(mod);
  }
}
