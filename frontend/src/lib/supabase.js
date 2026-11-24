function createMissingMethodError(method) {
  return new Error(`Supabase client is not installed in this frontend workspace. Missing call: ${method}.`);
}

const supabase = {
  from() {
    throw createMissingMethodError("from()");
  },
  storage: {
    from() {
      throw createMissingMethodError("storage.from()");
    }
  }
};

export { supabase };
