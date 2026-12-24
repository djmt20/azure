import { useLayoutEffect } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

/**
 * A page opened from a link starts at the top. Without this the browser kept the last page's position, so a product
 * opened from partway down the shop showed partway down too. Back and forward keep the browser's own position, and a
 * page swapped in place, such as by the language button, stays where it is.
 */
export function ScrollToTop() {
  const { pathname } = useLocation();
  const navigation = useNavigationType();
  useLayoutEffect(() => {
    if (navigation === 'PUSH') window.scrollTo(0, 0);
  }, [pathname, navigation]);
  return null;
}
