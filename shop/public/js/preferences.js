(() => {
  const translations = {
    'Admin':'Administración','Orders':'Pedidos','Profile':'Perfil','Cart':'Carrito','Log in':'Iniciar sesión','Sign up':'Crear cuenta','Log out':'Cerrar sesión',
    'Gear that earns its place in your pack.':'Equipo que merece un lugar en tu mochila.','Six things we actually take outside. Free returns for 30 days.':'Seis artículos que realmente llevamos al aire libre. Devoluciones gratis durante 30 días.',
    'Search products':'Buscar productos','Search name or description':'Buscar por nombre o descripción','Min RD$':'Mín. RD$','Max RD$':'Máx. RD$','Sort by':'Ordenar por','Apply':'Aplicar','All':'Todos','Add to cart':'Añadir al carrito','No products match those filters.':'Ningún producto coincide con esos filtros.','Your cart':'Tu carrito','Some items have less stock than the quantity in your cart. Adjust them to continue.':'Algunos artículos tienen menos existencias que la cantidad de tu carrito. Ajusta las cantidades para continuar.','each':'cada uno','only':'solo','Update':'Actualizar','Remove':'Eliminar','Subtotal':'Subtotal','ITBIS (18%)':'ITBIS (18%)','Shipping':'Envío','Total':'Total','PayPal can\'t charge in pesos, so you\'ll pay':'PayPal no puede cobrar en pesos, por lo que pagarás','Fix the quantities above to continue.':'Corrige las cantidades anteriores para continuar.','Continue to payment':'Continuar al pago','Your cart is empty.':'Tu carrito está vacío.','Browse the shop':'Explorar la tienda',
    'Checkout':'Finalizar compra','Delivery address':'Dirección de entrega','Full name':'Nombre completo','Phone':'Teléfono','Address':'Dirección','City':'Ciudad','Province':'Provincia','Street, number, sector':'Calle, número, sector','Pay with PayPal':'Pagar con PayPal',
    'Reset your password':'Restablecer tu contraseña','Email':'Correo electrónico','Send reset link':'Enviar enlace de restablecimiento','Create your account':'Crear tu cuenta','Name':'Nombre','Password':'Contraseña','New password':'Nueva contraseña','Save password':'Guardar contraseña','Resend verification email':'Reenviar correo de verificación','Send a new link':'Enviar un enlace nuevo','Forgot your password?':'¿Olvidaste tu contraseña?','New here?':'¿Eres nuevo aquí?','Create an account':'Crear una cuenta','Choose a new password':'Elige una nueva contraseña','Save changes':'Guardar cambios',
    'My profile':'Mi perfil','Personal information':'Información personal','Default delivery address':'Dirección de entrega predeterminada','We\'ll fill this in at checkout.':'Completaremos estos datos al finalizar la compra.','Change password':'Cambiar contraseña','Current password':'Contraseña actual','Update password':'Actualizar contraseña','Change email':'Cambiar correo electrónico','Waiting for confirmation:':'Esperando confirmación:','New email':'Correo electrónico nuevo','Send confirmation link':'Enviar enlace de confirmación','Profile saved.':'Perfil guardado.','Password updated.':'Contraseña actualizada.',
    'Your orders':'Tus pedidos','Payment received. Thank you!':'Pago recibido. ¡Gracias!','Track order':'Seguir pedido','No orders yet.':'Todavía no tienes pedidos.','All orders':'Todos los pedidos','Estimated delivery:':'Entrega estimada:','Tracking number:':'Número de seguimiento:','This order was refunded to your PayPal account.':'Este pedido fue reembolsado a tu cuenta de PayPal.','Note from the store:':'Nota de la tienda:','Paid via PayPal':'Pagado mediante PayPal','Delivering to':'Enviar a','Approximate delivery area':'Zona aproximada de entrega','ITBIS and shipping are added at checkout.':'El ITBIS y el envío se añaden al finalizar la compra.','Quantity':'Cantidad','Out of stock':'Agotado',
    'Add a product':'Añadir un producto','Description':'Descripción','Category':'Categoría','Price (RD$)':'Precio (RD$)','Stock':'Existencias','Photo':'Foto','Add product':'Añadir producto','Products':'Productos','All categories':'Todas las categorías','Filter':'Filtrar','Reset':'Restablecer','Save':'Guardar','Delete this product':'Eliminar este producto','Delete':'Eliminar','No products match those filters.':'Ningún producto coincide con esos filtros.','Categories':'Categorías','Rename':'Cambiar nombre','Move to General':'Mover a General','Recent orders':'Pedidos recientes','Ship to:':'Enviar a:','Carrier (optional)':'Transportista (opcional)','Tracking number (optional)':'Número de seguimiento (opcional)','Note for the customer (optional)':'Nota para el cliente (opcional)','Update':'Actualizar','Refund this order in full via PayPal':'Reembolsar este pedido completo mediante PayPal','Refund':'Reembolsar','Request blocked':'Solicitud bloqueada','Your session token was invalid. Reload the page and try again.':'El token de sesión no es válido. Recarga la página e inténtalo de nuevo.','Not found':'No encontrado','That page does not exist.':'Esa página no existe.','Something went wrong':'Algo salió mal','We hit an error. Please try again.':'Se produjo un error. Inténtalo de nuevo.',
    'Outdoor gear for long days.':'Equipo para largas jornadas al aire libre.','Language':'Idioma','Español':'Español','English':'Inglés','Dark mode':'Modo oscuro','Light mode':'Modo claro'
  };
  const reverse = Object.fromEntries(Object.entries(translations).map(([en,es]) => [es,en]));
  const getLang = () => localStorage.getItem('northlight-language') || 'en';
  const getTheme = () => localStorage.getItem('northlight-theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const translateText = (node, lang) => {
    if (!node || node.nodeType !== Node.TEXT_NODE || !node.nodeValue.trim()) return;
    const original = node.nodeValue.trim();
    const mapped = lang === 'es' ? translations[original] : reverse[original];
    if (mapped) node.nodeValue = node.nodeValue.replace(original, mapped);
  };
  const applyLanguage = (lang) => {
    document.documentElement.lang = lang;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let node; while ((node = walker.nextNode())) translateText(node, lang);
    document.querySelectorAll('[placeholder],[aria-label],[title]').forEach(el => {
      ['placeholder','aria-label','title'].forEach(attr => {
        const value = el.getAttribute(attr); if (!value) return;
        const mapped = lang === 'es' ? translations[value] : reverse[value]; if (mapped) el.setAttribute(attr, mapped);
      });
    });
    const languageButton = document.getElementById('language-toggle');
    if (languageButton) languageButton.textContent = lang === 'es' ? 'EN' : 'ES';
    updateThemeButton();
  };
  const applyTheme = (theme) => { document.documentElement.dataset.theme = theme; updateThemeButton(); };
  function updateThemeButton() {
    const button = document.getElementById('theme-toggle');
    if (button) button.textContent = getTheme() === 'dark' ? (getLang() === 'es' ? '☀ Modo claro' : '☀ Light mode') : (getLang() === 'es' ? '☾ Modo oscuro' : '☾ Dark mode');
  }
  document.addEventListener('DOMContentLoaded', () => {
    applyTheme(getTheme()); applyLanguage(getLang());
    document.getElementById('language-toggle')?.addEventListener('click', () => {
      const next = getLang() === 'en' ? 'es' : 'en'; localStorage.setItem('northlight-language', next); location.reload();
    });
    document.getElementById('theme-toggle')?.addEventListener('click', () => {
      const next = getTheme() === 'dark' ? 'light' : 'dark'; localStorage.setItem('northlight-theme', next); applyTheme(next);
    });
  });
})();
