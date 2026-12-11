<script setup lang="ts">
defineProps<{ name: string; price: string }>();
</script>

<template>
  <article class="bg-paper text-ink p-4 rounded-md">
    <h2 class="text-[15px] text-ink">{{ name }}</h2>
    <p class="mt-2 text-[#4f46e5]">{{ price }}</p>
    <button class="bg-accent px-[13px] rounded-[6px]">Add to cart</button>
  </article>
</template>

<style scoped>
.badge {
  color: #1f5c45;
  padding: 3px;
}
</style>
