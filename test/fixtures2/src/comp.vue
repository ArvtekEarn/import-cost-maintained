<template>
  <div>{{ a }}</div>
</template>

<script>
import { expect } from 'chai';
export default { name: 'x' };
</script>

<script setup lang="ts">
import { a } from 'exports-only';
const n = <number>(1 as any);
</script>
