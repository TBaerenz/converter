import type {
  ConverterCategory,
  ConverterModule,
  DetectedFile,
  FormatDefinition,
} from '../types/converter';

export interface TargetMatch {
  format: FormatDefinition;
  module: ConverterModule;
}

class ConverterRegistryImpl {
  private modules: ConverterModule[] = [];

  register(module: ConverterModule): void {
    const existingIdx = this.modules.findIndex((m) => m.id === module.id);
    if (existingIdx >= 0) {
      this.modules[existingIdx] = module;
    } else {
      this.modules.push(module);
    }
  }

  getAll(): ConverterModule[] {
    return [...this.modules];
  }

  getByCategory(category: ConverterCategory): ConverterModule[] {
    return this.modules.filter((m) => m.category === category);
  }

  getById(id: string): ConverterModule | undefined {
    return this.modules.find((m) => m.id === id);
  }

  /**
   * Liefert alle möglichen Zielformate für eine einzelne erkannte Datei.
   * Filtert identische Quell->Ziel-Formate heraus (außer wenn z. B. Re-Encoding/Qualität gewünscht,
   * aber primär sinnvolle Zielformate wie im Anforderungskatalog).
   */
  getTargetsForFile(file: DetectedFile): TargetMatch[] {
    const matches: TargetMatch[] = [];
    const seen = new Set<string>();

    for (const mod of this.modules) {
      if (!mod.inputFormats.includes(file.detectedFormat)) continue;
      for (const fmt of mod.outputFormats) {
        if (!mod.allowSameFormat && fmt.id === file.detectedFormat) continue;
        const key = `${mod.id}:${fmt.id}`;
        if (!seen.has(key)) {
          seen.add(key);
          matches.push({ format: fmt, module: mod });
        }
      }
    }

    return matches;
  }

  /**
   * Liefert gemeinsame Zielformate für alle ausgewählten Dateien (Schnittmenge der unterstützten Ziele).
   */
  getCommonTargetsForFiles(files: DetectedFile[]): TargetMatch[] {
    if (files.length === 0) return [];
    if (files.length === 1) return this.getTargetsForFile(files[0]);

    const perFileTargets = files.map((f) => this.getTargetsForFile(f));
    const first = perFileTargets[0];

    return first.filter((candidate) =>
      perFileTargets.slice(1).every((list) =>
        list.some((item) => item.format.id === candidate.format.id && item.module.id === candidate.module.id)
      )
    );
  }
}

export const converterRegistry = new ConverterRegistryImpl();
