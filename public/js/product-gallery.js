(() => {
  const main = document.getElementById('product-main-image');
  if (!main) return;
  document.querySelectorAll('.gallery-thumb').forEach(button => {
    button.addEventListener('click', () => {
      const nextImage = button.dataset.image;
      if (!nextImage) return;
      main.src = nextImage;
      document.querySelectorAll('.gallery-thumb').forEach(item => {
        item.classList.toggle('active', item === button);
      });
    });
  });
})();
