(() => {
  const language = () => localStorage.getItem('northlight-language') || 'en';
  const copy = {
    en: { none: 'No photos selected', selected: n => `${n} of 4 photo(s) selected`, tooMany: 'Please select no more than four images.', invalid: 'Only JPG, PNG and WebP images are accepted.', tooLarge: name => `${name} is larger than 2 MB.` },
    es: { none: 'No se han seleccionado fotos', selected: n => `${n} de 4 foto(s) seleccionada(s)`, tooMany: 'Selecciona un máximo de cuatro imágenes.', invalid: 'Solo se aceptan imágenes JPG, PNG y WebP.', tooLarge: name => `${name} supera los 2 MB.` }
  };
  document.querySelectorAll('.gallery-file-input').forEach(input => {
    input.addEventListener('change', () => {
      const t = copy[language()] || copy.en;
      const files = Array.from(input.files || []);
      const form = input.closest('label');
      const status = form.querySelector('.file-selection');
      const preview = form.querySelector('[data-preview]');
      preview.replaceChildren();
      if (files.length > 4) { input.value = ''; status.textContent = t.tooMany; return; }
      const badType = files.find(file => !['image/jpeg','image/png','image/webp'].includes(file.type));
      const tooLarge = files.find(file => file.size > 2 * 1024 * 1024);
      if (badType || tooLarge) { input.value = ''; status.textContent = badType ? t.invalid : t.tooLarge(tooLarge.name); return; }
      status.textContent = files.length ? t.selected(files.length) : t.none;
      files.forEach(file => {
        const img = document.createElement('img');
        img.alt = file.name;
        img.src = URL.createObjectURL(file);
        img.onload = () => URL.revokeObjectURL(img.src);
        preview.append(img);
      });
    });
  });
})();
