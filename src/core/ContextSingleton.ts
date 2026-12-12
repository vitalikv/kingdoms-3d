type ManagerClass<T extends ContextSingleton = ContextSingleton> = new () => T;

/** Для каждого класса и имени контекста создаётся свой экземпляр менеджера.
 * Основной поток и воркеры имеют независимые реестры.
 */
export abstract class ContextSingleton {
  private static readonly instances = new WeakMap<ManagerClass, Map<string, ContextSingleton>>();
  private static readonly defaults = new WeakMap<ManagerClass, string>();

  protected _contextName = 'main';

  public static inst<T extends ContextSingleton>(this: ManagerClass<T>, context?: string): T {
    const name = context ?? ContextSingleton.defaults.get(this) ?? 'main';
    const current = ContextSingleton.instances.get(this)?.get(name);
    if (current) return current as T;

    const instance = new this();
    ContextSingleton.setInstance.call(this, name, instance);
    return instance;
  }

  public static setInstance<T extends ContextSingleton>(
    this: ManagerClass<T>,
    context: string,
    instance: NoInfer<T>
  ): void {
    let instances = ContextSingleton.instances.get(this);
    if (!instances) {
      instances = new Map();
      ContextSingleton.instances.set(this, instances);
    }
    instance._contextName = context;
    instances.set(context, instance);
  }

  public static hasInstance(this: ManagerClass, context?: string): boolean {
    const name = context ?? ContextSingleton.defaults.get(this) ?? 'main';
    return ContextSingleton.instances.get(this)?.has(name) ?? false;
  }

  public static setDefaultContext(this: ManagerClass, context: string): void {
    ContextSingleton.defaults.set(this, context);
  }

  public static destroyInstance(this: ManagerClass, context?: string): void {
    const name = context ?? ContextSingleton.defaults.get(this) ?? 'main';
    ContextSingleton.instances.get(this)?.delete(name);
  }

  public static destroyAllInstances(this: ManagerClass): void {
    ContextSingleton.instances.delete(this);
    ContextSingleton.defaults.delete(this);
  }
}
