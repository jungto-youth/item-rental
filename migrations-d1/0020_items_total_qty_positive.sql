-- 물품 보유 수량 하한 — total_qty 는 1 이상이어야 한다.
--
-- items 는 reservations·item_photos·item_categories 가 참조하는 부모라 CHECK 를 넣으려면
-- 테이블 재작성이 필요하고, D1 에서는 FK 를 끌 수 없어 자식 테이블 백업이 따라온다.
-- 대신 DB 수준 트리거로 같은 불변식을 강제한다 — INSERT·UPDATE 모두 1 미만을 거절한다.
--
-- 적용 전 확인 (0건이어야 한다):
--   SELECT id, name, total_qty FROM items WHERE total_qty < 1;
-- 기존에 잘못된 행이 있으면 먼저 수량을 바로잡은 뒤 적용한다.
CREATE TRIGGER IF NOT EXISTS trg_items_total_qty_positive_insert
BEFORE INSERT ON items
FOR EACH ROW WHEN NEW.total_qty < 1
BEGIN
  SELECT RAISE(ABORT, 'items.total_qty must be >= 1');
END;

CREATE TRIGGER IF NOT EXISTS trg_items_total_qty_positive_update
BEFORE UPDATE OF total_qty ON items
FOR EACH ROW WHEN NEW.total_qty < 1
BEGIN
  SELECT RAISE(ABORT, 'items.total_qty must be >= 1');
END;
